/**
 * Production Secret & Environment Validator
 * Fails fast on startup if critical security tokens are missing, weak, or using dev defaults.
 */

const WEAK_PATTERNS = [
  'emerald_super_secret_cafe_jwt_key_2026',
  'emerald_table_token_default_secret_key',
  'emerald_razorpay_webhook_default_secret',
  'replace_with_strong_random_secret_in_production',
  'replace_with_hmac_secret_for_table_qr_tokens',
  'super_secret_jwt_emerald_key_change_in_production_9988',
  'secret',
  'default_secret',
  'password',
  '12345678',
  'adminpassword123',
  'DevAdmin@Emerald2026'
];

function isWeakSecret(val) {
  if (!val || typeof val !== 'string') return true;
  return WEAK_PATTERNS.some((p) => val.toLowerCase().includes(p.toLowerCase()));
}

function validateProductionSecrets() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    return;
  }

  const jwtSecret = process.env.JWT_SECRET;
  const tableSecret = process.env.TABLE_SIGNING_SECRET || process.env.TABLE_TOKEN_SECRET;
  const rzpKeyId = process.env.RAZORPAY_KEY_ID;
  const rzpKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const rzpWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const cloudKey = process.env.CLOUDINARY_API_KEY;
  const cloudSecret = process.env.CLOUDINARY_API_SECRET;

  const errors = [];

  if (!jwtSecret) {
    errors.push('JWT_SECRET environment variable is missing.');
  } else if (jwtSecret.length < 32) {
    errors.push(`JWT_SECRET is too short (${jwtSecret.length} chars). Must be at least 32 characters in production.`);
  } else if (isWeakSecret(jwtSecret)) {
    errors.push('JWT_SECRET contains a known weak or sample placeholder secret.');
  }

  if (!tableSecret) {
    errors.push('TABLE_SIGNING_SECRET (or TABLE_TOKEN_SECRET) environment variable is missing.');
  } else if (tableSecret.length < 32) {
    errors.push(`TABLE_SIGNING_SECRET is too short (${tableSecret.length} chars). Must be at least 32 characters in production.`);
  } else if (isWeakSecret(tableSecret)) {
    errors.push('TABLE_SIGNING_SECRET contains a known weak or sample placeholder secret.');
  } else if (jwtSecret && tableSecret === jwtSecret) {
    errors.push('TABLE_SIGNING_SECRET must be different from JWT_SECRET.');
  }

  if (!rzpKeyId || !rzpKeySecret || !rzpWebhookSecret) {
    errors.push('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are required in production.');
  } else if (isWeakSecret(rzpWebhookSecret)) {
    errors.push('RAZORPAY_WEBHOOK_SECRET contains a known weak or default secret.');
  }

  if (!cloudName || !cloudKey || !cloudSecret) {
    errors.push('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required in production.');
  }

  if (errors.length > 0) {
    console.error('\n====================================================================');
    console.error('  🛑 FATAL CONFIGURATION ERROR: INSECURE OR MISSING PRODUCTION SECRETS');
    console.error('====================================================================');
    errors.forEach((err) => console.error(`  - ${err}`));
    console.error('\nPlease set strong, cryptographically generated secrets in your production environment.');
    console.error('====================================================================\n');
    process.exit(1);
  }
}

module.exports = {
  validateProductionSecrets,
  WEAK_PATTERNS
};
