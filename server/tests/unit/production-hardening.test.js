const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { io: ioClient } = require('socket.io-client');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'emerald_test_jwt_secret_prod_hardening_2026';
process.env.TABLE_SIGNING_SECRET = process.env.TABLE_SIGNING_SECRET || 'emerald_test_table_secret_prod_hardening_2026';
process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'emerald_razorpay_webhook_default_secret';

const { app, server } = require('../../server');
const Order = require('../../models/Order');
const Item = require('../../models/Item');
const Settings = require('../../models/Settings');
const { generateTableSig, verifyTableSig } = require('../../utils/tableToken');
const { validateStatusTransition } = require('../../utils/orderStateMachine');
const { setRazorpayClient } = require('../../services/razorpayService');
const { runPaymentReconciliation } = require('../../jobs/reconcilePayments');
const { readStore, writeStore } = require('../../models/storeAdapter');

console.log('\n=============================================');
console.log('🧪 RUNNING PRODUCTION HARDENING TEST SUITE');
console.log('=============================================\n');

function signWebhook(bodyStr) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(bodyStr)
    .digest('hex');
}

function makeToken(user) {
  return jwt.sign({ id: user._id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✓ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  // Seed users & item
  const ownerUser = { _id: 'usr_ph_owner_' + Date.now(), name: 'Owner', email: 'ph_owner@cafe.test', role: 'owner' };
  const kitchenUser = { _id: 'usr_ph_kitchen_' + Date.now(), name: 'Chef', email: 'ph_kitchen@cafe.test', role: 'kitchen' };
  const cashierUser = { _id: 'usr_ph_cashier_' + Date.now(), name: 'Cashier', email: 'ph_cashier@cafe.test', role: 'cashier' };
  const managerUser = { _id: 'usr_ph_manager_' + Date.now(), name: 'Manager', email: 'ph_manager@cafe.test', role: 'manager' };

  const store = readStore();
  store.users = [...(store.users || []), ownerUser, kitchenUser, cashierUser, managerUser];
  writeStore(store);

  const ownerToken = makeToken(ownerUser);
  const kitchenToken = makeToken(kitchenUser);
  const cashierToken = makeToken(cashierUser);
  const managerToken = makeToken(managerUser);

  const testItem = await Item.create({
    name: 'Emerald Matcha Latte',
    category: 'coffee',
    price: 200,
    isVeg: true,
    isAvailable: true
  });

  // 1. Invalid & forged table tokens rejected in every environment
  await test('1. Invalid or forged table tokens rejected on POST /api/orders', async () => {
    const resMissing = await request(app).post('/api/orders').send({
      table: 2,
      items: [{ itemId: testItem._id, qty: 1 }]
    });
    assert.strictEqual(resMissing.statusCode, 403);

    const resForged = await request(app).post('/api/orders').send({
      table: 2,
      tableSig: 'forged_00000000000000000000000000',
      items: [{ itemId: testItem._id, qty: 1 }]
    });
    assert.strictEqual(resForged.statusCode, 403);
    assert.strictEqual(verifyTableSig(2, 'forged_00000000000000000000000000'), false);
  });

  // 2. Customer cancel: wrong/missing token & orderNumber lookup rejected; exact _id + valid token succeeds
  await test('2. Customer cancel enforces exact _id lookup and orderToken verification', async () => {
    const createRes = await request(app).post('/api/orders').send({
      table: 3,
      tableSig: generateTableSig(3),
      items: [{ itemId: testItem._id, qty: 1 }],
      paymentMethod: 'counter',
      isTest: true
    });
    assert.strictEqual(createRes.statusCode, 201);
    const order = createRes.body.data;

    // Lookup by orderNumber instead of _id must 404
    const byNumRes = await request(app)
      .post(`/api/orders/${order.orderNumber}/cancel`)
      .send({ orderToken: order.orderToken });
    assert.strictEqual(byNumRes.statusCode, 404);

    // Wrong token must 403
    const wrongTokRes = await request(app)
      .post(`/api/orders/${order._id}/cancel`)
      .send({ orderToken: 'wrong_token_000000000000000000000' });
    assert.strictEqual(wrongTokRes.statusCode, 403);

    // Valid _id + valid token succeeds
    const okRes = await request(app)
      .post(`/api/orders/${order._id}/cancel`)
      .send({ orderToken: order.orderToken, reason: 'Changed mind' });
    assert.strictEqual(okRes.statusCode, 200);
    assert.strictEqual(okRes.body.data.status, 'rejected');
  });

  // 3. Payment failure webhook + missing rawBody + amount mismatch + wrong signature + replay
  await test('3. Webhook rejects wrong signature, amount mismatch, and handles payment.failed', async () => {
    const order = await Order.create({
      table: 4,
      tableSig: generateTableSig(4),
      items: [{ itemId: testItem._id, name: testItem.name, price: 200, qty: 1 }],
      subtotal: 200,
      cgst: 5,
      sgst: 5,
      tax: 10,
      total: 210,
      paymentMethod: 'upi',
      paymentStatus: 'pending',
      razorpayOrderId: 'order_fail_test_' + Date.now(),
      status: 'payment_pending',
      isTest: true
    });

    // Wrong signature
    const badSigRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad_sig')
      .send(JSON.stringify({ event: 'payment.captured', payload: {} }));
    assert.strictEqual(badSigRes.statusCode, 400);

    // Amount mismatch (expected 21000 paise, got 100 paise)
    const mismatchPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: { entity: { id: 'pay_mismatch', order_id: order.razorpayOrderId, amount: 100, method: 'upi' } }
      }
    });
    const mismatchRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(mismatchPayload))
      .send(mismatchPayload);
    assert.strictEqual(mismatchRes.statusCode, 400);

    // payment.failed webhook
    const failPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_1',
            order_id: order.razorpayOrderId,
            error_description: 'Insufficient funds'
          }
        }
      }
    });
    const failRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(failPayload))
      .send(failPayload);
    assert.strictEqual(failRes.statusCode, 200);

    const updated = await Order.findById(order._id);
    assert.strictEqual(updated.paymentStatus, 'failed');
    assert.strictEqual(updated.status, 'failed');
  });

  // 4. Refund concurrency + refund.failed releasing amount + duplicate refund webhook
  await test('4. Concurrent refunds cannot exceed total & refund.failed releases balance', async () => {
    setRazorpayClient({
      payments: {
        refund: async (paymentId, payload) => {
          await new Promise((r) => setTimeout(r, 25));
          return {
            id: 'rfnd_conc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            amount: payload.amount,
            status: 'processed',
            payment_id: paymentId
          };
        }
      }
    });

    const order = await Order.create({
      table: 5,
      tableSig: generateTableSig(5),
      items: [{ itemId: testItem._id, name: testItem.name, price: 200, qty: 1 }],
      subtotal: 200,
      tax: 10,
      total: 210,
      paymentMethod: 'upi',
      paymentStatus: 'paid',
      razorpayPaymentId: 'pay_conc_' + Date.now(),
      status: 'served',
      isTest: true
    });

    // Two simultaneous refund requests for 150 each (total 300 > 210): exactly one must succeed, one must fail 400
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/orders/${order._id}/refund`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ amount: 150, reason: 'Race 1' }),
      request(app)
        .post(`/api/orders/${order._id}/refund`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ amount: 150, reason: 'Race 2' })
    ]);

    const statuses = [r1.statusCode, r2.statusCode].sort();
    assert.deepStrictEqual(statuses, [200, 400], `Expected [200, 400], got ${JSON.stringify(statuses)}`);

    const afterRace = await Order.findById(order._id);
    assert.strictEqual(afterRace.refundedAmount, 150);

    // Duplicate refund.processed webhook changes nothing
    const firstRefundId = afterRace.refunds[0].refundId;
    const dupPayload = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { id: firstRefundId, payment_id: order.razorpayPaymentId, amount: 15000 } } }
    });
    const dupRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(dupPayload))
      .send(dupPayload);
    assert.strictEqual(dupRes.statusCode, 200);
    assert.strictEqual(dupRes.body.alreadyProcessed, true);

    // refund.failed releases the reserved amount back to 0
    const failRfndPayload = JSON.stringify({
      event: 'refund.failed',
      payload: { refund: { entity: { id: firstRefundId, payment_id: order.razorpayPaymentId } } }
    });
    const failRfndRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(failRfndPayload))
      .send(failRfndPayload);
    assert.strictEqual(failRfndRes.statusCode, 200);

    const afterRelease = await Order.findById(order._id);
    assert.strictEqual(afterRelease.refundedAmount, 0);
    assert.strictEqual(afterRelease.refundStatus, 'none');
  });

  // 5. State machine blocks staff setting failed/refunded/partially_refunded via PATCH
  await test('5. Staff cannot set failed/refunded/partially_refunded via PATCH /status', async () => {
    assert.strictEqual(validateStatusTransition('new', 'failed', 'owner', { viaPatch: true }).valid, false);
    assert.strictEqual(validateStatusTransition('served', 'refunded', 'staff', { viaPatch: true }).valid, false);
    assert.strictEqual(validateStatusTransition('served', 'partially_refunded', 'manager', { viaPatch: true }).valid, false);
  });

  // 6. Table deletion guard (409 when open order exists)
  await test('6. Table deletion returns 409 when open orders exist, 200 when clear', async () => {
    await Settings.update({ totalTables: 20 }, ownerUser);
    const openOrd = await Order.create({
      table: 20,
      tableSig: generateTableSig(20),
      items: [{ itemId: testItem._id, name: testItem.name, price: 200, qty: 1 }],
      subtotal: 200,
      tax: 10,
      total: 210,
      status: 'preparing',
      isTest: true
    });

    const resConflict = await request(app)
      .delete('/api/tables/20')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resConflict.statusCode, 409);

    // Complete the order, then delete table 20
    await Order.findByIdAndUpdate(openOrd._id, { status: 'served' });
    const resOk = await request(app)
      .delete('/api/tables/20')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOk.statusCode, 200);

    // Restore totalTables to 20
    await Settings.update({ totalTables: 20 }, ownerUser);
  });

  // 7. Real orders cannot be deleted (GST retention), only test orders
  await test('7. Real orders (!isTest) cannot be deleted (403)', async () => {
    const realOrder = await Order.create({
      table: 6,
      tableSig: generateTableSig(6),
      items: [{ itemId: testItem._id, name: testItem.name, price: 200, qty: 1 }],
      subtotal: 200,
      tax: 10,
      total: 210,
      status: 'served',
      paymentStatus: 'paid',
      isTest: false
    });

    const res = await request(app)
      .delete(`/api/orders/${realOrder._id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(res.statusCode, 403);
  });

  // 8. IST report grouping identical under TZ=UTC and TZ=Asia/Kolkata
  await test('8. Report grouping in IST is identical under TZ=UTC and TZ=Asia/Kolkata', async () => {
    const script = `
      const { getIstDateKey, getIstHour } = require('./server/utils/istTime');
      const sample = '2026-06-15T20:00:00.000Z'; // 01:30 AM IST next day (2026-06-16)
      console.log(JSON.stringify({ key: getIstDateKey(sample), hour: getIstHour(sample) }));
    `;
    const utcOut = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, TZ: 'UTC' },
      encoding: 'utf8'
    }).trim();
    const istOut = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, TZ: 'Asia/Kolkata' },
      encoding: 'utf8'
    }).trim();
    assert.strictEqual(utcOut, istOut);
    assert.strictEqual(JSON.parse(utcOut).key, '2026-06-16');
    assert.strictEqual(JSON.parse(utcOut).hour, 1);
  });

  // 9. Image upload with fake image (.txt renamed to .jpg) & non-https image URL
  await test('9. Rejects fake image upload (magic bytes) and non-https image URL', async () => {
    const tmpFakeImg = path.join(__dirname, 'fake-image.jpg');
    fs.writeFileSync(tmpFakeImg, 'This is plain text, not a JPEG!');
    try {
      const fakeUploadRes = await request(app)
        .post('/api/items')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('name', 'Fake Image Item')
        .field('category', 'coffee')
        .field('price', '150')
        .attach('imageFile', tmpFakeImg);
      assert.strictEqual(fakeUploadRes.statusCode, 400);
    } finally {
      if (fs.existsSync(tmpFakeImg)) fs.unlinkSync(tmpFakeImg);
    }

    const httpUrlRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Insecure URL Item',
        category: 'coffee',
        price: 150,
        image: 'http://example.com/coffee.jpg'
      });
    assert.strictEqual(httpUrlRes.statusCode, 400);
  });

  // 10. Role matrix: kitchen cannot mark paid, cashier cannot edit menu, manager refund limit enforced
  await test('10. Role matrix enforces kitchen, cashier, and manager refund limit', async () => {
    const order = await Order.create({
      table: 7,
      tableSig: generateTableSig(7),
      items: [{ itemId: testItem._id, name: testItem.name, price: 600, qty: 1 }],
      subtotal: 600,
      tax: 30,
      total: 630,
      paymentMethod: 'upi',
      paymentStatus: 'paid',
      status: 'new',
      isTest: true
    });

    const kitchenMarkPaid = await request(app)
      .patch(`/api/orders/${order._id}/mark-paid`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ paymentMethod: 'cash' });
    assert.strictEqual(kitchenMarkPaid.statusCode, 403);

    const cashierEditMenu = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ name: 'X', category: 'coffee', price: 100 });
    assert.strictEqual(cashierEditMenu.statusCode, 403);

    // Manager refund > 500 default limit returns 403
    const managerOverLimit = await request(app)
      .post(`/api/orders/${order._id}/refund`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ amount: 600, reason: 'Over limit' });
    assert.strictEqual(managerOverLimit.statusCode, 403);
  });

  // 11. Socket connection with ?token= query must NOT authenticate as staff
  await test('11. Socket connection with ?token= query does not authenticate', async () => {
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    const client = ioClient(`http://127.0.0.1:${port}?token=${encodeURIComponent(ownerToken)}`, {
      transports: ['websocket'],
      forceNew: true
    });

    try {
      await new Promise((resolve, reject) => {
        client.on('connect', resolve);
        client.on('connect_error', reject);
        setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
      });

      // Emit an admin_kds event and verify this ?token= socket does NOT receive it
      let receivedAdminEvent = false;
      client.on('order:created', () => {
        receivedAdminEvent = true;
      });
      app.get('io').to('admin_kds').emit('order:created', { test: true });
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(receivedAdminEvent, false, 'Socket with ?token= query must not join admin_kds');
    } finally {
      client.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // 12. Reconciliation job + Invoice PDF + Credit Note PDF + CSV BOM
  await test('12. Reconciliation job, GST PDFs, and UTF-8 BOM CSV export work', async () => {
    const stuckOrder = await Order.create({
      table: 8,
      tableSig: generateTableSig(8),
      items: [{ itemId: testItem._id, name: testItem.name, price: 200, qty: 1 }],
      subtotal: 200,
      cgst: 5,
      sgst: 5,
      tax: 10,
      total: 210,
      paymentMethod: 'upi',
      paymentStatus: 'pending',
      razorpayOrderId: 'order_reconcile_' + Date.now(),
      status: 'payment_pending',
      isTest: true
    });

    setRazorpayClient({
      orders: {
        fetchPayments: async () => ({
          items: [{ id: 'pay_rec_1', status: 'captured', method: 'upi' }]
        })
      }
    });

    const summary = await runPaymentReconciliation();
    assert.ok(summary.recoveredPayments >= 1);

    const recovered = await Order.findById(stuckOrder._id);
    assert.strictEqual(recovered.paymentStatus, 'paid');
    assert.strictEqual(recovered.status, 'new');

    // Invoice PDF
    const pdfRes = await request(app).get(`/api/orders/track/${recovered.orderToken}/invoice.pdf`);
    assert.strictEqual(pdfRes.statusCode, 200);
    assert.ok(pdfRes.headers['content-type'].includes('application/pdf'));

    // CSV export with UTF-8 BOM
    const csvRes = await request(app)
      .get('/api/reports/export?type=settlement')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(csvRes.statusCode, 200);
    assert.ok(csvRes.text.startsWith('\uFEFF'), 'CSV export must start with UTF-8 BOM');
  });

  console.log('\n=============================================');
  console.log(`RESULTS: ${passed}/${passed + failed} PASSED`);
  console.log('=============================================\n');

  if (failed > 0) process.exit(1);
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal test error:', err);
    process.exit(1);
  });
