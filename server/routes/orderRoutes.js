const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/orderController');
const { protect, requirePermission, requireOwner } = require('../middleware/auth');
const { orderLimiter, cancelLimiter } = require('../middleware/rateLimiter');
const {
  validateBody,
  validateQuery,
  createOrderSchema,
  updateOrderStatusSchema,
  cancelOrderSchema,
  markPaidSchema,
  refundOrderSchema,
  emailInvoiceSchema,
  ordersQuerySchema
} = require('../middleware/validate');

// Public customer order placement & cancel (separate rate limiters & Zod validated)
router.post('/', orderLimiter, validateBody(createOrderSchema), createOrder);
router.post('/:id/cancel', cancelLimiter, validateBody(cancelOrderSchema), cancelOrder);

// Public unguessable order tracking & customer PDF invoice/credit-note download
router.get('/track/:token', trackOrder);
router.get('/track/:token/invoice.pdf', downloadInvoicePdf);
router.get('/track/:token/credit-note.pdf', downloadCreditNotePdf);

// Staff / Admin endpoints (Protected with RBAC permissions & Zod)
router.get('/', protect, requirePermission('orders:read'), validateQuery(ordersQuerySchema), getAllOrders);
router.get('/:id', protect, requirePermission('orders:read'), getOrderById);
router.patch('/:id/status', protect, requirePermission('orders:status'), validateBody(updateOrderStatusSchema), updateOrderStatus);
router.patch('/:id/mark-paid', protect, requirePermission('orders:mark_paid'), validateBody(markPaidSchema), markOrderPaid);
router.get('/:id/invoice', protect, requirePermission('orders:invoice'), getInvoiceData);
router.get('/:id/invoice.pdf', protect, requirePermission('orders:invoice'), downloadInvoicePdf);
router.post('/:id/invoice/email', protect, requirePermission('orders:invoice'), validateBody(emailInvoiceSchema), emailInvoice);
router.get('/:id/credit-note.pdf', protect, requirePermission('orders:invoice'), downloadCreditNotePdf);
router.get('/:id/print/bill', protect, requirePermission('orders:invoice'), printBill);
router.get('/:id/print/kot', protect, requirePermission('orders:kot'), printKot);
router.delete('/:id', protect, requireOwner, deleteOrder);
router.post('/:id/refund', protect, requirePermission('orders:refund'), validateBody(refundOrderSchema), refundOrder);

module.exports = router;
