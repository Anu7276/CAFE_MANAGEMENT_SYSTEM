const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';
const keyId = process.env.RAZORPAY_KEY_ID || '';
const keySecret = process.env.RAZORPAY_KEY_SECRET || '';
const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';

if (isProd && (!keyId || !keySecret || !webhookSecret)) {
  throw new Error('FATAL: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are mandatory in production.');
}

let razorpayClient = null;

if (keyId && keySecret) {
  try {
    const Razorpay = require('razorpay');
    razorpayClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret
    });
    console.log('✓ Razorpay SDK initialized');
  } catch (err) {
    if (isProd) {
      throw new Error(`FATAL: Failed to initialize Razorpay SDK in production: ${err.message}`);
    }
    console.log('ℹ Razorpay running in local dev simulation mode');
  }
} else {
  console.log('ℹ Razorpay live keys not provided; running in local dev simulation mode');
}

/**
 * Create a Razorpay Order for UPI / Card / Netbanking / Wallet checkout
 */
async function createRazorpayOrder({ amount, currency = 'INR', receipt, notes = {} }) {
  const amountInPaise = Math.round(Number(amount) * 100);

  if (razorpayClient) {
    return await razorpayClient.orders.create({
      amount: amountInPaise,
      currency,
      receipt,
      notes
    });
  }

  if (isProd) {
    throw new Error('Razorpay client is not initialized in production');
  }

  return {
    id: 'order_sim_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex'),
    entity: 'order',
    amount: amountInPaise,
    amount_paid: 0,
    amount_due: amountInPaise,
    currency,
    receipt,
    status: 'created',
    attempts: 0,
    notes,
    created_at: Math.floor(Date.now() / 1000),
    isSimulation: true
  };
}

/**
 * Verify client-returned payment signature
 */
function verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) {
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return false;
  }

  if (!isProd && !keySecret && razorpayOrderId.startsWith('order_sim_')) {
    return true;
  }

  const effectiveKeySecret = keySecret || (!isProd ? 'emerald_mock_secret' : '');
  if (!effectiveKeySecret) {
    return false;
  }

  const generatedSignature = crypto
    .createHmac('sha256', effectiveKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  try {
    const a = Buffer.from(generatedSignature, 'utf8');
    const b = Buffer.from(String(razorpaySignature), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Verify webhook HMAC signature from Razorpay using rawBody
 */
function verifyWebhookSignature(rawBody, signature) {
  if (!rawBody || !signature) return false;
  const effectiveWebhookSecret = webhookSecret || (!isProd ? 'emerald_razorpay_webhook_default_secret' : '');
  if (!effectiveWebhookSecret) return false;

  const expectedSignature = crypto
    .createHmac('sha256', effectiveWebhookSecret)
    .update(rawBody)
    .digest('hex');

  try {
    const a = Buffer.from(expectedSignature, 'utf8');
    const b = Buffer.from(String(signature), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Issue a full or partial refund via Razorpay Payments API
 */
async function createRazorpayRefund({ paymentId, amount, notes = {} }) {
  const amountInPaise = Math.round(Number(amount) * 100);

  if (razorpayClient && razorpayClient.payments && typeof razorpayClient.payments.refund === 'function') {
    return await razorpayClient.payments.refund(paymentId, {
      amount: amountInPaise,
      notes
    });
  }

  if (isProd) {
    throw new Error('Razorpay client is not initialized in production');
  }

  return {
    id: 'rfnd_sim_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex'),
    entity: 'refund',
    amount: amountInPaise,
    currency: 'INR',
    payment_id: paymentId,
    notes,
    receipt: `rcpt_rfnd_${Date.now()}`,
    status: 'processed',
    created_at: Math.floor(Date.now() / 1000),
    isSimulation: true
  };
}

async function fetchOrderPayments(razorpayOrderId) {
  if (razorpayClient && razorpayClient.orders && typeof razorpayClient.orders.fetchPayments === 'function') {
    return await razorpayClient.orders.fetchPayments(razorpayOrderId);
  }
  return { items: [] };
}

async function fetchRazorpayRefund(refundId) {
  if (razorpayClient && razorpayClient.refunds && typeof razorpayClient.refunds.fetch === 'function') {
    return await razorpayClient.refunds.fetch(refundId);
  }
  return null;
}

function setRazorpayClient(client) {
  razorpayClient = client;
}

function getRazorpayClient() {
  return razorpayClient;
}

module.exports = {
  createRazorpayOrder,
  verifyPaymentSignature,
  verifyWebhookSignature,
  createRazorpayRefund,
  fetchOrderPayments,
  fetchRazorpayRefund,
  setRazorpayClient,
  getRazorpayClient
};
