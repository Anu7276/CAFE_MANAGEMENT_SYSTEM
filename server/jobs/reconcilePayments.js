const Order = require('../models/Order');
const AuditLog = require('../models/AuditLog');
const { fetchOrderPayments, fetchRazorpayRefund } = require('../services/razorpayService');
const { commitRefundReservation, releaseRefundReservation } = require('../utils/refundLedger');
const { logger } = require('../config/logger');

const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Reconciles stuck payment_pending orders and unknown refunds older than 1 hour.
 * Safe to run periodically (every 5 minutes) or on-demand in tests.
 */
async function runPaymentReconciliation(io = null) {
  const summary = {
    checkedOrders: 0,
    recoveredPayments: 0,
    checkedRefunds: 0,
    resolvedRefunds: 0
  };

  let orders = [];
  try {
    orders = await Order.find();
  } catch (err) {
    logger.warn({ err: err.message }, '[Reconcile] Skipping run: unable to query orders');
    return summary;
  }

  // 1. Find orders stuck in payment_pending with a razorpayOrderId
  const stuckOrders = orders.filter(
    (o) => o.status === 'payment_pending' && o.paymentStatus !== 'paid' && o.razorpayOrderId && !o.isDeleted
  );

  for (const order of stuckOrders) {
    summary.checkedOrders += 1;
    try {
      const paymentsResp = await fetchOrderPayments(order.razorpayOrderId);
      const items = paymentsResp?.items || [];
      const captured = items.find((p) => p.status === 'captured');

      if (captured) {
        const now = new Date().toISOString();
        const updatedOrder = await Order.findOneAndUpdate(
          { razorpayOrderId: order.razorpayOrderId, paymentStatus: { $ne: 'paid' } },
          {
            $set: {
              paymentStatus: 'paid',
              paymentMethod: captured.method || order.paymentMethod || 'upi',
              razorpayPaymentId: captured.id,
              paidAt: now,
              status: 'new'
            },
            $push: {
              statusHistory: {
                status: 'new',
                timestamp: now,
                note: 'Payment recovered by 5-minute reconciliation job; dispatched to kitchen'
              }
            }
          },
          { new: true }
        );

        if (updatedOrder) {
          summary.recoveredPayments += 1;
          logger.info(
            { orderId: updatedOrder._id, orderNumber: updatedOrder.orderNumber, paymentId: captured.id },
            '[Reconcile] Recovered captured Razorpay payment for stuck order'
          );

          await AuditLog.logAction({
            userId: 'reconciler',
            userEmail: 'system@reconciler',
            userRole: 'system',
            action: 'reconcile_payment_recovered',
            entity: 'Order',
            entityId: updatedOrder._id,
            details: { razorpayOrderId: order.razorpayOrderId, razorpayPaymentId: captured.id }
          });

          if (io) {
            io.to('admin_kds').emit('order:created', updatedOrder);
            io.to(`order_${updatedOrder.orderToken}`).emit('order:status', {
              orderNumber: updatedOrder.orderNumber,
              orderToken: updatedOrder.orderToken,
              status: updatedOrder.status,
              paymentStatus: 'paid'
            });
          }
        }
      }
    } catch (err) {
      logger.warn({ orderId: order._id, err: err.message }, '[Reconcile] Failed checking order payments');
    }
  }

  // 2. Find unknown refunds older than 1 hour
  const cutoffMs = Date.now() - ONE_HOUR_MS;
  for (const order of orders) {
    const unknownRefunds = (order.refunds || []).filter(
      (r) => r.status === 'unknown' && r.refundId && new Date(r.createdAt || order.createdAt).getTime() <= cutoffMs
    );

    for (const rfnd of unknownRefunds) {
      summary.checkedRefunds += 1;
      try {
        const remote = await fetchRazorpayRefund(rfnd.refundId);
        if (!remote) continue;

        if (remote.status === 'processed') {
          await commitRefundReservation(order._id, rfnd.reservationId || rfnd.refundId, {
            refundId: rfnd.refundId,
            status: 'processed',
            creditNoteNumber: rfnd.creditNoteNumber,
            note: `Reconciler confirmed refund ${rfnd.refundId} processed`
          });
          summary.resolvedRefunds += 1;
          await AuditLog.logAction({
            userId: 'reconciler',
            userEmail: 'system@reconciler',
            userRole: 'system',
            action: 'reconcile_refund_processed',
            entity: 'Order',
            entityId: order._id,
            details: { refundId: rfnd.refundId }
          });
        } else if (remote.status === 'failed') {
          await releaseRefundReservation(order._id, rfnd.refundId);
          summary.resolvedRefunds += 1;
          await AuditLog.logAction({
            userId: 'reconciler',
            userEmail: 'system@reconciler',
            userRole: 'system',
            action: 'reconcile_refund_failed_released',
            entity: 'Order',
            entityId: order._id,
            details: { refundId: rfnd.refundId }
          });
        }
      } catch (err) {
        logger.warn({ orderId: order._id, refundId: rfnd.refundId, err: err.message }, '[Reconcile] Failed checking refund');
      }
    }
  }

  return summary;
}

function startReconciliationJob(io, intervalMs = 5 * 60 * 1000) {
  const timer = setInterval(() => {
    runPaymentReconciliation(io).catch((err) => {
      logger.error({ err: err.message }, '[Reconcile] Unhandled reconciliation error');
    });
  }, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}

module.exports = {
  runPaymentReconciliation,
  startReconciliationJob
};
