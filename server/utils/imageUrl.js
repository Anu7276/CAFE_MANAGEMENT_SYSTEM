/**
 * Image URL & Magic-Byte Validation Helpers
 * - Enforces HTTPS-only URLs for external/Cloudinary images in production
 * - Detects real image MIME types from file magic bytes (prevents renamed .txt/.html/.svg XSS)
 */

const ALLOWED_IMAGE_HOSTS = [
  'res.cloudinary.com',
  'images.unsplash.com'
];

/**
 * Validates that an image URL is safe (HTTPS only; optional host allowlist).
 * Allows relative /uploads/ paths only in non-production environments.
 * @param {string} rawUrl
 * @param {{ requireHttps?: boolean, cloudinaryOnly?: boolean }} [options]
 * @returns {{ valid: boolean, reason?: string }}
 */
function validateImageUrl(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'Image URL is required' };
  }

  const trimmed = rawUrl.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (trimmed.startsWith('/uploads/')) {
    if (isProd) {
      return { valid: false, reason: 'Local /uploads/ image paths are not permitted in production' };
    }
    return { valid: true };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid image URL format' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Image URL must use https://' };
  }

  if (options.cloudinaryOnly && parsed.hostname !== 'res.cloudinary.com') {
    return { valid: false, reason: 'Image URL must be hosted on res.cloudinary.com' };
  }

  if (isProd && !ALLOWED_IMAGE_HOSTS.includes(parsed.hostname)) {
    return { valid: false, reason: `Image host "${parsed.hostname}" is not in the allowed CDN list` };
  }

  return { valid: true };
}

/**
 * Detects image MIME type by inspecting magic bytes (file header).
 * Supports JPEG, PNG, GIF, and WebP. Rejects SVG, HTML, text, or executables.
 * @param {Buffer} buffer
 * @returns {string | null} Detected MIME type or null if not a supported raster image
 */
function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: GIF87a or GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

module.exports = {
  ALLOWED_IMAGE_HOSTS,
  validateImageUrl,
  detectImageMime
};
