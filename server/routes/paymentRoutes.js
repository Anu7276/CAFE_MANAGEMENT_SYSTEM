const express = require('express');
const router = express.Router();
const {
  initiatePayment,
  verifyPayment,
  handleWebhook
} = require('../controllers/paymentController');
const { paymentLimiter } = require('../middleware/rateLimiter');
const { validateBody, initiatePaymentSchema, verifyPaymentSchema } = require('../middleware/validate');

// Customer or Staff initiate Razorpay checkout order
router.post('/razorpay/create-order', paymentLimiter, validateBody(initiatePaymentSchema), initiatePayment);

// Customer verify signature after completing payment
router.post('/razorpay/verify', paymentLimiter, validateBody(verifyPaymentSchema), verifyPayment);

// Razorpay server-to-server webhook (verifies signature against raw request body)
router.post('/webhook', handleWebhook);

module.exports = router;
