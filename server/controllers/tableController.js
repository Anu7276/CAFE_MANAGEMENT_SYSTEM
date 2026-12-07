const QRCode = require('qrcode');
const Settings = require('../models/Settings');
const Order = require('../models/Order');
const AuditLog = require('../models/AuditLog');
const { generateTableSig } = require('../utils/tableToken');

const OPEN_ORDER_STATUSES = ['payment_pending', 'new', 'preparing', 'ready'];

/**
 * Get all tables with signed QR codes and current order activity
 */
const getTables = async (req, res, next) => {
  try {
    const settings = await Settings.get();
    const totalTables = Number(settings.totalTables) || 20;
    const publicUrl = process.env.PUBLIC_URL || process.env.CLIENT_URL || 'http://localhost:5173';

    const activeOrders = await Order.find();
    const openOrders = activeOrders.filter((o) => OPEN_ORDER_STATUSES.includes(o.status) && !o.isDeleted);

    const tables = [];
    for (let i = 1; i <= totalTables; i++) {
      const sig = generateTableSig(i);
      const targetUrl = `${publicUrl}/t/${i}?sig=${sig}`;
      const qrDataUri = await QRCode.toDataURL(targetUrl, {
        errorCorrectionLevel: 'H',
        margin: 1,
        width: 320,
        color: {
          dark: '#071a12',
          light: '#ffffff'
        }
      });

      const tableOrders = openOrders.filter((o) => Number(o.table) === i);

      tables.push({
        tableNumber: i,
        sig,
        targetUrl,
        qrDataUri,
        activeOrdersCount: tableOrders.length,
        hasActiveOrder: tableOrders.length > 0,
        activeOrders: tableOrders.map((o) => ({
          _id: o._id,
          orderNumber: o.orderNumber,
          orderToken: o.orderToken,
          status: o.status,
          total: o.total
        }))
      });
    }

    res.json({
      success: true,
      count: tables.length,
      data: tables
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get single table QR data
 */
const getTableQr = async (req, res, next) => {
  try {
    const tableNumber = Number(req.params.table);
    if (!tableNumber || tableNumber < 1 || tableNumber > 100) {
      return res.status(400).json({ success: false, message: 'Invalid table number' });
    }

    const publicUrl = process.env.PUBLIC_URL || process.env.CLIENT_URL || 'http://localhost:5173';
    const sig = generateTableSig(tableNumber);
    const targetUrl = `${publicUrl}/t/${tableNumber}?sig=${sig}`;

    const qrDataUri = await QRCode.toDataURL(targetUrl, {
      errorCorrectionLevel: 'H',
      margin: 1,
      width: 400,
      color: {
        dark: '#071a12',
        light: '#ffffff'
      }
    });

    res.json({
      success: true,
      data: {
        tableNumber,
        sig,
        targetUrl,
        qrDataUri
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete/deactivate a table.
 * Blocks deletion with 409 Conflict if the table has any open order
 * (payment_pending, new, preparing, ready).
 */
const deleteTable = async (req, res, next) => {
  try {
    const tableNumber = Number(req.params.table);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 100) {
      return res.status(400).json({ success: false, message: 'Invalid table number' });
    }

    const settings = await Settings.get();
    const totalTables = Number(settings.totalTables) || 20;
    if (tableNumber > totalTables) {
      return res.status(404).json({ success: false, message: `Table ${tableNumber} does not exist` });
    }

    const orders = await Order.find({ table: tableNumber });
    const openOrders = orders.filter(
      (o) => OPEN_ORDER_STATUSES.includes(o.status) && !o.isDeleted
    );

    if (openOrders.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete Table ${tableNumber}: it has ${openOrders.length} open order(s) (${openOrders.map((o) => `#${o.orderNumber} [${o.status}]`).join(', ')}). Complete or cancel them first.`
      });
    }

    const nextTotalTables = tableNumber === totalTables ? Math.max(1, totalTables - 1) : totalTables;
    if (nextTotalTables !== totalTables) {
      await Settings.update({ totalTables: nextTotalTables }, req.user || {});
    }

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'table_deleted',
      entity: 'Table',
      entityId: String(tableNumber),
      details: { tableNumber, previousTotalTables: totalTables, newTotalTables: nextTotalTables },
      ip: req.ip
    });

    res.json({
      success: true,
      message: `Table ${tableNumber} removed successfully`,
      data: { tableNumber, totalTables: nextTotalTables }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getTables,
  getTableQr,
  deleteTable,
  OPEN_ORDER_STATUSES
};
