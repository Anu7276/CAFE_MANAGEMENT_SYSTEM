const crypto = require('crypto');
const Order = require('../models/Order');
const Item = require('../models/Item');
const Settings = require('../models/Settings');
const AuditLog = require('../models/AuditLog');
const InvoiceSequence = require('../models/InvoiceSequence');
const IdempotencyKey = require('../models/IdempotencyKey');
const { verifyTableSig } = require('../utils/tableToken');
const { validateStatusTransition } = require('../utils/orderStateMachine');
const { generateBillHtml, generateKotHtml } = require('../utils/invoiceGenerator');
const { generateInvoicePdfBuffer, generateCreditNotePdfBuffer } = require('../utils/pdfGenerator');
const { sendInvoiceEmail } = require('../services/emailService');
const { createRazorpayRefund } = require('../services/razorpayService');
const { reserveRefund, commitRefundReservation, releaseRefundReservation } = require('../utils/refundLedger');

/**
 * Server-side price calculation and order creation with idempotency and signed table token verification.
 */
const createOrder = async (req, res, next) => {
  try {
    const { table, items, note, paymentMethod, tableSig } = req.body;
    const idempotencyKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || null;

    // 0. Check Master "Accepting Orders" Switch & Online Payment Gate
    const settings = await Settings.get();
    if (settings && settings.acceptingOrders === false) {
      return res.status(403).json({
        success: false,
        message: 'The café is currently paused and not accepting new orders. Please check with staff.'
      });
    }

    if (['upi', 'card', 'netbanking', 'wallet'].includes(paymentMethod) && settings.onlinePaymentEnabled === false) {
      return res.status(403).json({
        success: false,
        message: 'Online payments are currently disabled. Please select Pay at Counter.'
      });
    }

    const enabledMethods = settings.enabledPaymentMethods || {};
    if (enabledMethods[paymentMethod] === false) {
      return res.status(403).json({
        success: false,
        message: `Payment method '${paymentMethod}' is currently disabled by the café.`
      });
    }

    // 1. Idempotency Check & Atomic Reservation
    if (idempotencyKey) {
      const existing = await Order.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        return res.status(200).json({
          success: true,
          message: 'Idempotent replay: Order already processed',
          data: existing,
          isIdempotentReplay: true
        });
      }

      // Atomically reserve the key across shared instances
      const reservation = await IdempotencyKey.reserve(idempotencyKey);
      if (!reservation.isNew) {
        let resolvedOrder = reservation.existing?.order || await Order.findByIdempotencyKey(idempotencyKey);
        if (!resolvedOrder) {
          for (let i = 0; i < 30; i++) {
            await new Promise((r) => setTimeout(r, 100));
            resolvedOrder = await IdempotencyKey.getOrder(idempotencyKey) || await Order.findByIdempotencyKey(idempotencyKey);
            if (resolvedOrder) break;
          }
        }

        if (resolvedOrder) {
          return res.status(200).json({
            success: true,
            message: 'Idempotent replay: Order already processed',
            data: resolvedOrder,
            isIdempotentReplay: true
          });
        }
      }
    }

    // 2. Table Validation & HMAC Signature Check
    const tableNumber = Number(table);
    if (!tableNumber || tableNumber < 1 || tableNumber > 50) {
      return res.status(400).json({ success: false, message: 'Invalid table number (1-50)' });
    }

    const providedSig = tableSig || req.headers['x-table-sig'] || req.query.sig;
    const isSigValid = verifyTableSig(tableNumber, providedSig);

    if (!isSigValid) {
      return res.status(403).json({
        success: false,
        message: 'Security verification failed: Invalid or missing signed table token. Please re-scan the QR code at your table.'
      });
    }

    // 2b. Table Abuse Prevention: Per-table open order cap check
    const maxOpenOrders = Number(settings.maxOpenOrdersPerTable) || 3;
    const tableOrders = await Order.find({ table: tableNumber });
    const activeTableOrders = tableOrders.filter(
      o => ['new', 'preparing', 'payment_pending'].includes(o.status) && !o.isDeleted
    );

    if (activeTableOrders.length >= maxOpenOrders) {
      return res.status(429).json({
        success: false,
        message: `Table ${tableNumber} has reached the maximum allowed limit of ${maxOpenOrders} open orders. Please wait for current orders to be served.`
      });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Cart cannot be empty' });
    }

    // 3. Strict Server-Side Price Calculation from DB ONLY
    // Ignore any client-sent prices to eliminate price tampering
    let calculatedSubtotal = 0;
    const validatedItems = [];

    for (const item of items) {
      const itemId = item.itemId || item._id;
      if (!itemId) {
        return res.status(400).json({ success: false, message: 'Missing item id in cart' });
      }

      const dbItem = await Item.findById(itemId);
      if (!dbItem) {
        return res.status(400).json({ success: false, message: `Menu item not found: ${itemId}` });
      }

      if (dbItem.isAvailable === false) {
        return res.status(400).json({
          success: false,
          message: `"${dbItem.name}" is currently sold out and cannot be ordered.`
        });
      }

      const qty = Math.max(1, Math.min(20, Number(item.qty) || 1));
      let unitPrice = Number(dbItem.price);

      // Validate size extra from database definition
      let selectedSize = '';
      if (item.size && Array.isArray(dbItem.sizes) && dbItem.sizes.length > 0) {
        const matchedSize = dbItem.sizes.find(
          s => s.name.toLowerCase() === String(item.size).toLowerCase()
        );
        if (matchedSize) {
          selectedSize = matchedSize.name;
          unitPrice += Number(matchedSize.extra || 0);
        }
      }

      const lineTotal = unitPrice * qty;
      calculatedSubtotal += lineTotal;

      validatedItems.push({
        itemId: dbItem._id,
        name: dbItem.name,
        category: dbItem.category,
        emoji: dbItem.emoji || '☕',
        price: unitPrice,
        size: selectedSize,
        qty,
        lineTotal
      });
    }

    // Server-side coupon/discount validation
    let discount = 0;
    const rawCoupon = req.body.couponCode ? String(req.body.couponCode).trim().toUpperCase() : null;
    let appliedCoupon = null;
    if (rawCoupon === 'EMERALD10') {
      discount = Math.min(100, Math.round(calculatedSubtotal * 0.1 * 100) / 100);
      appliedCoupon = 'EMERALD10';
    } else if (rawCoupon === 'WELCOME50' && calculatedSubtotal >= 299) {
      discount = 50;
      appliedCoupon = 'WELCOME50';
    }

    const taxableAmount = Math.max(0, Math.round((calculatedSubtotal - discount) * 100) / 100);
    const cgstRate = Number(settings.cgstRate ?? 2.5);
    const sgstRate = Number(settings.sgstRate ?? 2.5);
    const cgst = Math.round(taxableAmount * (cgstRate / 100) * 100) / 100;
    const sgst = Math.round(taxableAmount * (sgstRate / 100) * 100) / 100;
    const tax = Math.round((cgst + sgst) * 100) / 100;
    const total = Math.round((taxableAmount + tax) * 100) / 100;

    // Generate unguessable random token for public customer status tracking
    const orderToken = crypto.randomBytes(16).toString('hex');

    // Online Payment Gate: If enabled, orders stay in payment_pending until Razorpay verification
    const isOnlineOrder = ['upi', 'card', 'netbanking', 'wallet'].includes(paymentMethod || 'counter');
    const requirePrePayment = Boolean(settings.requirePaymentBeforeKds) && isOnlineOrder;
    const initialStatus = requirePrePayment ? 'payment_pending' : 'new';

    // Generate atomic, gap-free GST invoice number per financial year (CE/YYYY-YY/000001)
    const isTestOrder = Boolean(req.body.isTest);
    const invoiceNumber = isTestOrder
      ? `TEST-${Date.now().toString().slice(-6)}`
      : await InvoiceSequence.claimNext();

    let order;
    try {
      order = await Order.create({
        orderToken,
        idempotencyKey,
        invoiceNumber,
        table: tableNumber,
        tableSig: providedSig || (isSigValid ? 'valid' : 'dev_unsigned'),
        items: validatedItems,
        subtotal: calculatedSubtotal,
        discount,
        couponCode: appliedCoupon,
        cgst,
        sgst,
        tax,
        total,
        note: note ? String(note).slice(0, 300) : '',
        paymentMethod: paymentMethod || 'counter',
        paymentStatus: 'pending',
        status: initialStatus,
        isTest: isTestOrder
      });

      if (idempotencyKey) {
        await IdempotencyKey.complete(idempotencyKey, order);
      }
    } catch (err) {
      if (idempotencyKey && (err.code === 11000 || err.message?.includes('E11000'))) {
        const existing = await Order.findByIdempotencyKey(idempotencyKey) || await IdempotencyKey.getOrder(idempotencyKey);
        if (existing) {
          return res.status(200).json({
            success: true,
            message: 'Idempotent replay: Order already processed',
            data: existing,
            isIdempotentReplay: true
          });
        }
      }
      throw err;
    }

    // 4. Scoped Socket.IO room broadcast (No global leaks)
    const io = req.app.get('io');
    if (io) {
      // Only emit to kitchen KDS if payment is not gated
      if (!requirePrePayment) {
        io.to('admin_kds').emit('order:created', order);
      }
      // Emit to customer's private room
      io.to(`order_${order.orderToken}`).emit('order:created', order);
    }

    res.status(201).json({
      success: true,
      message: 'Order placed successfully',
      data: order
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Public customer order tracking by unguessable orderToken
 */
const trackOrder = async (req, res, next) => {
  try {
    const { token } = req.params;
    if (!token) {
      return res.status(400).json({ success: false, message: 'Order token is required' });
    }

    const order = await Order.findByToken(token);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const settings = await Settings.get();

    // Return safe customer-facing view
    res.json({
      success: true,
      data: {
        orderNumber: order.orderNumber,
        orderToken: order.orderToken,
        table: order.table,
        status: order.status,
        statusHistory: order.statusHistory || [],
        items: order.items,
        subtotal: order.subtotal,
        tax: order.tax,
        cgst: order.cgst,
        sgst: order.sgst,
        total: order.total,
        note: order.note,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        gstin: settings.gstin || '',
        fssai: settings.fssai || '',
        cafeName: settings.cafeName || 'Café Emerald',
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Staff / Admin get order by ID or orderNumber
 */
const getOrderById = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
    res.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
};

/**
 * Staff / Admin list all orders with filters, date ranges, and pagination
 */
const getAllOrders = async (req, res, next) => {
  try {
    const { status, table, paymentStatus, search, startDate, endDate, includeTest, page = 1, limit = 50 } = req.query;
    let orders = await Order.find();

    // Exclude test orders unless explicitly requested by staff query (?includeTest=true)
    if (includeTest !== 'true') {
      orders = orders.filter(o => !o.isTest);
    }

    if (status && status !== 'all') {
      orders = orders.filter(o => o.status === status);
    }
    if (table) {
      orders = orders.filter(o => Number(o.table) === Number(table));
    }
    if (paymentStatus && paymentStatus !== 'all') {
      orders = orders.filter(o => o.paymentStatus === paymentStatus);
    }
    if (startDate) {
      const start = new Date(startDate).getTime();
      orders = orders.filter(o => new Date(o.createdAt).getTime() >= start);
    }
    if (endDate) {
      const end = new Date(endDate).getTime();
      orders = orders.filter(o => new Date(o.createdAt).getTime() <= end);
    }
    if (search) {
      const q = String(search).toLowerCase();
      orders = orders.filter(o =>
        String(o.orderNumber).includes(q) ||
        (o.items && o.items.some(i => i.name && i.name.toLowerCase().includes(q))) ||
        (o.note && o.note.toLowerCase().includes(q))
      );
    }

    const totalCount = orders.length;
    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.max(1, Math.min(200, Number(limit)));
    const paginatedOrders = orders.slice((pageNum - 1) * limitNum, pageNum * limitNum);

    res.json({
      success: true,
      count: paginatedOrders.length,
      totalCount,
      page: pageNum,
      totalPages: Math.ceil(totalCount / limitNum),
      data: paginatedOrders
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Staff / Admin update order status with state machine enforcement & scoped socket updates
 */
const updateOrderStatus = async (req, res, next) => {
  try {
    const { status, note } = req.body;

    const existingOrder = await Order.findById(req.params.id);
    if (!existingOrder) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    // Strict State Machine Verification (blocks staff from setting payment/refund/failed via PATCH)
    const transitionCheck = validateStatusTransition(
      existingOrder.status,
      status,
      req.user?.role || 'staff',
      { viaPatch: true }
    );

    if (!transitionCheck.valid) {
      return res.status(400).json({
        success: false,
        message: transitionCheck.error
      });
    }

    const order = await Order.findByIdAndUpdate(req.params.id, {
      status,
      statusNote: note
    });

    const io = req.app.get('io');
    if (io) {
      // Notify staff/KDS
      io.to('admin_kds').emit('order:updated', order);
      // Notify customer in their private order room
      io.to(`order_${order.orderToken}`).emit('order:status', {
        orderNumber: order.orderNumber,
        orderToken: order.orderToken,
        status: order.status,
        updatedAt: order.updatedAt,
        statusHistory: order.statusHistory
      });
    }

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'order_status_updated',
      entity: 'Order',
      entityId: order._id,
      details: { from: existingOrder.status, to: status, orderNumber: order.orderNumber },
      ip: req.ip
    });

    res.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
};

/**
 * Staff / Admin mark order as paid (cash / counter)
 */
const markOrderPaid = async (req, res, next) => {
  try {
    const { paymentMethod = 'cash' } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const isNewlyDispatched = order.status === 'payment_pending';
    const updates = {
      paymentStatus: 'paid',
      paymentMethod,
      paidAt: new Date().toISOString()
    };

    if (isNewlyDispatched) {
      updates.status = 'new';
      updates.statusHistory = [
        ...(order.statusHistory || []),
        { status: 'new', timestamp: new Date().toISOString(), note: 'Paid at counter; dispatched to kitchen' }
      ];
    }

    const updated = await Order.findByIdAndUpdate(req.params.id, updates);

    const io = req.app.get('io');
    if (io) {
      if (isNewlyDispatched) {
        io.to('admin_kds').emit('order:created', updated);
      } else {
        io.to('admin_kds').emit('order:updated', updated);
      }
      io.to(`order_${order.orderToken}`).emit('order:status', {
        orderNumber: order.orderNumber,
        orderToken: order.orderToken,
        status: updated.status,
        paymentStatus: 'paid',
        paymentMethod
      });
    }

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'order_marked_paid',
      entity: 'Order',
      entityId: order._id,
      details: { paymentMethod, total: order.total },
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Order successfully marked as paid',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get structured legal GST invoice data
 */
const getInvoiceData = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const settings = await Settings.get();
    const invoiceNumber = order.invoiceNumber || (await InvoiceSequence.getOrAssignForOrder(order));

    res.json({
      success: true,
      data: {
        invoiceNumber,
        cafeName: settings.cafeName,
        gstin: settings.gstin,
        fssai: settings.fssai,
        address: settings.address,
        phone: settings.phone,
        sacCode: '996331',
        orderNumber: order.orderNumber,
        orderToken: order.orderToken,
        table: order.table,
        createdAt: order.createdAt,
        items: order.items,
        subtotal: order.subtotal,
        cgst: order.cgst || (order.tax / 2),
        sgst: order.sgst || (order.tax / 2),
        tax: order.tax,
        total: order.total,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        paidAt: order.paidAt || null
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Generate 80mm printable customer thermal receipt
 */
const printBill = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).send('<h3>Order not found</h3>');
    }

    const settings = await Settings.get();
    const html = generateBillHtml(order, settings);
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error) {
    next(error);
  }
};

/**
 * Generate 80mm printable Kitchen Order Ticket (KOT)
 */
const printKot = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).send('<h3>Order not found</h3>');
    }

    const html = generateKotHtml(order);
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error) {
    next(error);
  }
};

/**
 * Customer cancel order (looks up by exact _id ONLY, verifies orderToken)
 */
const cancelOrder = async (req, res, next) => {
  try {
    const { orderToken, reason } = req.body;
    const order = await Order.findByExactId(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const expectedBuf = Buffer.from(String(order.orderToken || ''), 'utf8');
    const providedBuf = Buffer.from(String(orderToken || ''), 'utf8');
    const tokenMatches =
      expectedBuf.length > 0 &&
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf);

    if (!tokenMatches) {
      return res.status(403).json({ success: false, message: 'Invalid or missing order token' });
    }

    if (!['payment_pending', 'new'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel order in '${order.status}' state. Please speak with café staff.`
      });
    }

    if (order.paymentStatus === 'paid') {
      return res.status(400).json({
        success: false,
        message: 'Paid orders cannot be self-cancelled. Please ask staff for a refund.'
      });
    }

    const updated = await Order.findByIdAndUpdate(order._id, {
      status: 'rejected',
      statusNote: reason ? `Cancelled by customer: ${reason}` : 'Cancelled by customer'
    });

    const io = req.app.get('io');
    if (io) {
      io.to('admin_kds').emit('order:updated', updated);
      io.to(`order_${order.orderToken}`).emit('order:status', {
        orderNumber: updated.orderNumber,
        orderToken: updated.orderToken,
        status: updated.status,
        updatedAt: updated.updatedAt,
        statusHistory: updated.statusHistory
      });
    }

    await AuditLog.logAction({
      userId: 'customer',
      userEmail: 'customer@table',
      userRole: 'customer',
      action: 'order_cancelled_by_customer',
      entity: 'Order',
      entityId: order._id,
      details: { orderNumber: order.orderNumber, reason: reason || 'Customer cancelled' },
      ip: req.ip
    });

    res.json({ success: true, message: 'Order cancelled', data: updated });
  } catch (error) {
    next(error);
  }
};

/**
 * Staff / Admin delete order (ONLY test orders may be deleted; real orders are retained for GST records)
 */
const deleteOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (!order.isTest) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Real customer orders cannot be deleted due to statutory GST record retention requirements. Use refund or reject instead.'
      });
    }

    await Order.findByIdAndDelete(order._id);

    await AuditLog.logAction({
      action: 'ORDER_DELETED',
      userId: req.user?._id || 'system',
      userEmail: req.user?.email || 'staff',
      userRole: req.user?.role || 'owner',
      entity: 'Order',
      entityId: order._id,
      details: {
        orderId: order._id,
        orderNumber: order.orderNumber,
        isTest: order.isTest,
        total: order.total
      },
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Test order deleted successfully',
      data: { _id: order._id, orderNumber: order.orderNumber }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Owner / Manager refund endpoint (full or partial amount) using atomic refund ledger
 */
const refundOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { amount, reason } = req.body || {};

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.paymentStatus !== 'paid') {
      return res.status(400).json({ success: false, message: 'Cannot refund an unpaid order' });
    }

    const previouslyRefunded = Number(order.refundedAmount || 0);
    const maxRefundable = Math.max(0, Math.round((Number(order.total) - previouslyRefunded) * 100) / 100);

    if (maxRefundable <= 0) {
      return res.status(400).json({ success: false, message: 'Order has already been fully refunded' });
    }

    const refundAmount = amount !== undefined && amount !== null ? Number(amount) : maxRefundable;
    if (isNaN(refundAmount) || refundAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Refund amount must be a positive number' });
    }

    // Role-based refund limit check: managers have a configurable limit; owners are unlimited
    const userRole = req.user?.role === 'admin' ? 'owner' : (req.user?.role || 'owner');
    if (userRole === 'manager') {
      const settings = await Settings.get();
      const managerLimit = Number(settings.managerRefundLimit ?? 500);
      if (refundAmount > managerLimit) {
        return res.status(403).json({
          success: false,
          message: `Forbidden: Manager refund limit is ₹${managerLimit}. Ask the owner to process ₹${refundAmount}.`
        });
      }
    }

    // Generate atomic, gap-free GST Credit Note number (CE-CN/YYYY-YY/000001)
    const creditNoteNumber = await InvoiceSequence.claimNextCreditNote();

    // Atomically reserve the refund amount in the ledger before calling Razorpay
    const reservation = await reserveRefund(
      order._id,
      refundAmount,
      reason || 'Customer requested refund',
      creditNoteNumber
    );

    if (!reservation.ok) {
      return res.status(reservation.statusCode || 400).json({
        success: false,
        message: reservation.error
      });
    }

    let razorpayRefund = null;
    try {
      if (order.razorpayPaymentId) {
        razorpayRefund = await createRazorpayRefund({
          paymentId: order.razorpayPaymentId,
          amount: refundAmount,
          notes: {
            reason: reason || 'Customer requested refund',
            creditNoteNumber,
            orderId: String(order._id)
          }
        });
      } else {
        razorpayRefund = {
          id: 'rfnd_cash_' + Date.now(),
          status: 'processed',
          amount: Math.round(refundAmount * 100)
        };
      }
    } catch (gatewayErr) {
      // Gateway call failed — release reserved balance so it can be retried
      await releaseRefundReservation(order._id, reservation.reservationId);
      return res.status(502).json({
        success: false,
        message: `Refund gateway error: ${gatewayErr.message}`
      });
    }

    const newRefundedTotal = Number(reservation.order.refundedAmount || 0);
    const refundStatus = reservation.order.refundStatus;

    const updatedOrder = await commitRefundReservation(order._id, reservation.reservationId, {
      refundId: razorpayRefund.id,
      status: razorpayRefund.status || 'processed',
      creditNoteNumber,
      note: `Refund of ₹${refundAmount} (${razorpayRefund.status || 'processed'}). Credit Note: ${creditNoteNumber}. Reason: ${reason || 'N/A'}`
    });

    const refundEntry = (updatedOrder.refunds || []).find((r) => r.refundId === razorpayRefund.id) || {
      refundId: razorpayRefund.id,
      amount: refundAmount,
      reason: reason || 'Customer requested refund',
      creditNoteNumber,
      status: razorpayRefund.status || 'processed',
      createdAt: new Date().toISOString()
    };

    await AuditLog.logAction({
      userId: req.user?._id || 'owner',
      userEmail: req.user?.email || 'owner',
      userRole: req.user?.role || 'owner',
      action: 'ORDER_REFUNDED',
      entity: 'Order',
      entityId: order._id,
      details: {
        refundId: razorpayRefund.id,
        amount: refundAmount,
        previouslyRefunded,
        newRefundedTotal,
        refundStatus,
        creditNoteNumber,
        reason: reason || 'Customer requested refund'
      },
      ip: req.ip
    });

    const io = req.app.get('io');
    if (io) {
      io.to('admin_kds').emit('order:refunded', updatedOrder);
      io.to(`order_${order.orderToken}`).emit('order:refunded', updatedOrder);
    }

    res.status(200).json({
      success: true,
      message: `Refund of ₹${refundAmount} processed successfully. Credit Note: ${creditNoteNumber}`,
      data: {
        order: updatedOrder,
        refund: refundEntry,
        creditNoteNumber
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Download GST Tax Invoice PDF (by staff id or public orderToken)
 */
const downloadInvoicePdf = async (req, res, next) => {
  try {
    const order = req.params.token
      ? await Order.findByToken(req.params.token)
      : await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const settings = await Settings.get();
    if (!order.invoiceNumber) {
      order.invoiceNumber = await InvoiceSequence.getOrAssignForOrder(order);
    }

    const pdfBuffer = await generateInvoicePdfBuffer(order, settings);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${order.orderNumber}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * Download GST Credit Note PDF for a refunded order
 */
const downloadCreditNotePdf = async (req, res, next) => {
  try {
    const order = req.params.token
      ? await Order.findByToken(req.params.token)
      : await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
    if (!order.refunds || order.refunds.length === 0) {
      return res.status(400).json({ success: false, message: 'No refunds recorded for this order' });
    }

    const settings = await Settings.get();
    const targetRefund = req.query.refundId
      ? order.refunds.find((r) => r.refundId === req.query.refundId)
      : order.refunds[order.refunds.length - 1];

    const pdfBuffer = await generateCreditNotePdfBuffer(order, targetRefund, settings);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="credit-note-${order.orderNumber}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

/**
 * Admin endpoint to email GST invoice PDF to customer
 */
const emailInvoice = async (req, res, next) => {
  try {
    const { email } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const settings = await Settings.get();
    if (!order.invoiceNumber) {
      order.invoiceNumber = await InvoiceSequence.getOrAssignForOrder(order);
    }

    const pdfBuffer = await generateInvoicePdfBuffer(order, settings);
    const result = await sendInvoiceEmail({
      to: email,
      order,
      pdfBuffer,
      cafeName: settings.cafeName || 'Café Emerald'
    });

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'invoice_emailed',
      entity: 'Order',
      entityId: order._id,
      details: { to: email, configured: result.configured, sent: result.sent },
      ip: req.ip
    });

    if (!result.configured) {
      return res.status(200).json({
        success: true,
        sent: false,
        configured: false,
        message: 'Email provider is not configured (set RESEND_API_KEY). Invoice PDF is ready for download.'
      });
    }

    res.json({ success: true, sent: true, id: result.id, message: `Invoice emailed to ${email}` });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createOrder,
  trackOrder,
  getOrderById,
  getAllOrders,
  updateOrderStatus,
  cancelOrder,
  markOrderPaid,
  getInvoiceData,
  printBill,
  printKot,
  downloadInvoicePdf,
  downloadCreditNotePdf,
  emailInvoice,
  deleteOrder,
  refundOrder
};
