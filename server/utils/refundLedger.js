const crypto = require('crypto');
const Order = require('../models/Order');

/**
 * Atomic Refund Ledger
 * Prevents concurrent or duplicate refund requests/webhooks from exceeding order.total.
 * Uses MongoDB aggregation-pipeline update when connected, and an in-process mutex in dev store mode.
 */

let devRefundMutex = Promise.resolve();

function withDevMutex(fn) {
  const run = devRefundMutex.then(fn, fn);
  devRefundMutex = run.catch(() => {});
  return run;
}

/**
 * Atomically reserve a refund amount on an order.
 * Checks that paymentStatus === 'paid' and (refundedAmount + amount <= total).
 * Inserts a pending refund entry with a unique reservationId.
 *
 * @param {string} orderId
 * @param {number} amount
 * @param {string} reason
 * @param {string} creditNoteNumber
 * @returns {Promise<{ ok: boolean, reservationId?: string, order?: object, error?: string, statusCode?: number }>}
 */
async function reserveRefund(orderId, amount, reason = 'Customer requested refund', creditNoteNumber = null) {
  const numericAmount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { ok: false, statusCode: 400, error: 'Refund amount must be a positive number' };
  }

  const reservationId = `resv_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();

  if (Order.isMongoConnected && Order.isMongoConnected()) {
    const OrderModel = Order.mongooseModel;
    const entry = {
      refundId: reservationId,
      reservationId,
      amount: numericAmount,
      reason,
      creditNoteNumber,
      status: 'pending',
      createdAt: now
    };

    // Aggregation-pipeline atomic update (supported in MongoDB 4.2+ and Mongoose 8)
    const updated = await OrderModel.findOneAndUpdate(
      {
        _id: orderId,
        paymentStatus: 'paid',
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$refundedAmount', 0] }, numericAmount] },
            '$total'
          ]
        }
      },
      [
        {
          $set: {
            refundedAmount: {
              $round: [{ $add: [{ $ifNull: ['$refundedAmount', 0] }, numericAmount] }, 2]
            },
            refunds: {
              $concatArrays: [{ $ifNull: ['$refunds', []] }, [entry]]
            }
          }
        },
        {
          $set: {
            refundStatus: {
              $cond: [{ $gte: ['$refundedAmount', '$total'] }, 'full', 'partial']
            },
            creditNoteNumber: { $ifNull: [creditNoteNumber, '$creditNoteNumber'] }
          }
        }
      ],
      { new: true }
    );

    if (!updated) {
      const existing = await Order.findById(orderId);
      if (!existing) {
        return { ok: false, statusCode: 404, error: 'Order not found' };
      }
      if (existing.paymentStatus !== 'paid') {
        return { ok: false, statusCode: 400, error: 'Cannot refund an unpaid order' };
      }
      const remaining = Math.max(0, Math.round((Number(existing.total) - Number(existing.refundedAmount || 0)) * 100) / 100);
      return {
        ok: false,
        statusCode: 400,
        error: remaining <= 0
          ? 'Order has already been fully refunded'
          : `Refund amount (₹${numericAmount}) exceeds maximum refundable balance (₹${remaining})`
      };
    }

    return {
      ok: true,
      reservationId,
      order: updated.toObject ? updated.toObject() : updated
    };
  }

  // Dev store fallback with in-process mutex
  return withDevMutex(async () => {
    const existing = await Order.findById(orderId);
    if (!existing) {
      return { ok: false, statusCode: 404, error: 'Order not found' };
    }
    if (existing.paymentStatus !== 'paid') {
      return { ok: false, statusCode: 400, error: 'Cannot refund an unpaid order' };
    }

    const previouslyRefunded = Number(existing.refundedAmount || 0);
    const maxRefundable = Math.max(0, Math.round((Number(existing.total) - previouslyRefunded) * 100) / 100);
    if (maxRefundable <= 0) {
      return { ok: false, statusCode: 400, error: 'Order has already been fully refunded' };
    }
    if (numericAmount > maxRefundable) {
      return {
        ok: false,
        statusCode: 400,
        error: `Refund amount (₹${numericAmount}) exceeds maximum refundable balance (₹${maxRefundable})`
      };
    }

    const newRefundedTotal = Math.round((previouslyRefunded + numericAmount) * 100) / 100;
    const isFullRefund = newRefundedTotal >= Number(existing.total);
    const refundStatus = isFullRefund ? 'full' : 'partial';

    const entry = {
      refundId: reservationId,
      reservationId,
      amount: numericAmount,
      reason,
      creditNoteNumber,
      status: 'pending',
      createdAt: now
    };

    const updated = await Order.findByIdAndUpdate(
      existing._id,
      {
        $set: {
          refundStatus,
          refundedAmount: newRefundedTotal,
          creditNoteNumber: creditNoteNumber || existing.creditNoteNumber
        },
        $push: {
          refunds: entry
        }
      },
      { new: true }
    );

    return { ok: true, reservationId, order: updated };
  });
}

/**
 * Finalize a reserved refund with the gateway refundId and status ('processed' | 'pending' | 'unknown').
 */
async function commitRefundReservation(orderId, reservationId, { refundId, status = 'processed', creditNoteNumber, note }) {
  const finalize = async () => {
    const order = await Order.findById(orderId);
    if (!order) return null;

    const updatedRefunds = (order.refunds || []).map((r) => {
      if (r.reservationId === reservationId || r.refundId === reservationId) {
        return {
          ...r,
          refundId: refundId || r.refundId,
          status,
          creditNoteNumber: creditNoteNumber || r.creditNoteNumber
        };
      }
      return r;
    });

    const isFullRefund = Number(order.refundedAmount || 0) >= Number(order.total);
    const updates = {
      refunds: updatedRefunds
    };

    if (status === 'processed' && isFullRefund) {
      updates.status = 'refunded';
    } else if (status === 'processed' && order.refundStatus === 'partial' && order.status === 'served') {
      updates.status = 'partially_refunded';
    }

    const pushPayload = note
      ? { statusHistory: { status: updates.status || order.status, timestamp: new Date().toISOString(), note } }
      : undefined;

    if (Order.isMongoConnected && Order.isMongoConnected()) {
      const updateDoc = { $set: updates };
      if (pushPayload) updateDoc.$push = pushPayload;
      const doc = await Order.mongooseModel.findByIdAndUpdate(order._id, updateDoc, { new: true });
      return doc ? (doc.toObject ? doc.toObject() : doc) : null;
    }

    const updateDoc = { $set: updates };
    if (pushPayload) updateDoc.$push = pushPayload;
    return await Order.findByIdAndUpdate(order._id, updateDoc, { new: true });
  };

  if (Order.isMongoConnected && Order.isMongoConnected()) {
    return await finalize();
  }
  return withDevMutex(finalize);
}

/**
 * Release a reserved or failed refund amount back to the order's refundable balance.
 */
async function releaseRefundReservation(orderId, targetRefundOrReservationId) {
  const release = async () => {
    const order = await Order.findById(orderId);
    if (!order) return null;

    let releasedAmount = 0;
    const updatedRefunds = (order.refunds || []).map((r) => {
      if (
        (r.reservationId === targetRefundOrReservationId || r.refundId === targetRefundOrReservationId) &&
        r.status !== 'failed'
      ) {
        releasedAmount = Number(r.amount || 0);
        return { ...r, status: 'failed' };
      }
      return r;
    });

    if (releasedAmount <= 0) {
      return order;
    }

    const newRefundedTotal = Math.max(
      0,
      Math.round((Number(order.refundedAmount || 0) - releasedAmount) * 100) / 100
    );
    const refundStatus =
      newRefundedTotal <= 0
        ? 'none'
        : newRefundedTotal >= Number(order.total)
          ? 'full'
          : 'partial';

    return await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          refunds: updatedRefunds,
          refundedAmount: newRefundedTotal,
          refundStatus
        }
      },
      { new: true }
    );
  };

  if (Order.isMongoConnected && Order.isMongoConnected()) {
    return await release();
  }
  return withDevMutex(release);
}

module.exports = {
  reserveRefund,
  commitRefundReservation,
  releaseRefundReservation
};
