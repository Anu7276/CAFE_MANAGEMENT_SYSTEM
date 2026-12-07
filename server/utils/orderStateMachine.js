/**
 * Server-enforced Order State Machine
 * Transitions:
 * - payment_pending -> new, rejected, failed
 * - new -> preparing, rejected, partially_refunded, refunded
 * - preparing -> ready, rejected, partially_refunded, refunded
 * - ready -> served, partially_refunded, refunded
 * - served -> partially_refunded, refunded
 * - partially_refunded -> refunded
 * - failed -> terminal
 * - rejected -> terminal
 * - refunded -> terminal
 *
 * Note: Staff cannot set payment/refund/failed statuses ('failed', 'partially_refunded', 'refunded')
 * through PATCH /api/orders/:id/status; those are driven only by payment/refund workflows.
 */

const VALID_TRANSITIONS = {
  payment_pending: ['new', 'rejected', 'failed'],
  new: ['preparing', 'rejected'],
  preparing: ['ready', 'rejected'],
  ready: ['served'],
  served: ['partially_refunded', 'refunded'],
  partially_refunded: ['refunded'],
  failed: [],
  rejected: [],
  refunded: []
};

const STAFF_DISALLOWED_STATUSES = ['failed', 'partially_refunded', 'refunded'];

/**
 * Validates if the proposed status transition is permitted.
 * @param {string} currentStatus
 * @param {string} nextStatus
 * @param {string} role
 * @param {{ viaPatch?: boolean }} [options]
 * @returns {{ valid: boolean, error?: string }}
 */
function validateStatusTransition(currentStatus, nextStatus, role = 'staff', options = {}) {
  if (options.viaPatch && STAFF_DISALLOWED_STATUSES.includes(nextStatus)) {
    return {
      valid: false,
      error: `Staff cannot set order status to '${nextStatus}' directly via status PATCH. Use payment or refund endpoints.`
    };
  }

  if (currentStatus === nextStatus) {
    return { valid: true };
  }

  const allowedNext = VALID_TRANSITIONS[currentStatus] || [];

  if (allowedNext.includes(nextStatus)) {
    return { valid: true };
  }

  // Owner / manager override exception: allow moving ready back to preparing if kitchen needs re-work
  if (['owner', 'manager'].includes(role) && currentStatus === 'ready' && nextStatus === 'preparing') {
    return { valid: true };
  }

  return {
    valid: false,
    error: `Illegal state transition: Cannot change order from '${currentStatus}' to '${nextStatus}'. Permitted transitions: [${allowedNext.join(', ') || 'None (Terminal state)'}]`
  };
}

module.exports = {
  VALID_TRANSITIONS,
  STAFF_DISALLOWED_STATUSES,
  validateStatusTransition
};
