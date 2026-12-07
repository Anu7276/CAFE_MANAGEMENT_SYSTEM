const crypto = require('crypto');

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

const getSecret = () => {
  const secret = process.env.TABLE_SIGNING_SECRET || process.env.TABLE_TOKEN_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: TABLE_SIGNING_SECRET is required in production.');
  }
  return process.env.JWT_SECRET || DEV_EPHEMERAL_SECRET;
};

/**
 * Generate HMAC-SHA256 signature for a table number.
 * @param {number|string} table
 * @returns {string} 32-char hex signature
 */
function generateTableSig(table) {
  const secret = getSecret();
  return crypto.createHmac('sha256', secret).update(String(table)).digest('hex').slice(0, 32);
}

/**
 * Verify if provided signature matches table number using timingSafeEqual.
 * @param {number|string} table
 * @param {string} sig
 * @returns {boolean}
 */
function verifyTableSig(table, sig) {
  if (!table || !sig) return false;
  const expected = generateTableSig(table);
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(String(sig), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

module.exports = {
  generateTableSig,
  verifyTableSig
};
