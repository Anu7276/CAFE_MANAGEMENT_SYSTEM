const fs = require('fs');
const { detectImageMime } = require('../utils/imageUrl');

/**
 * Middleware that inspects uploaded file magic bytes after Multer saves/buffers it.
 * Rejects fake images (e.g., a .txt or .html file renamed to .jpg) with 400.
 */
function imageGuard(req, res, next) {
  if (!req.file) {
    return next();
  }

  try {
    let headerBuf = req.file.buffer;
    if (!headerBuf && req.file.path && fs.existsSync(req.file.path)) {
      const fd = fs.openSync(req.file.path, 'r');
      try {
        headerBuf = Buffer.alloc(16);
        const bytesRead = fs.readSync(fd, headerBuf, 0, 16, 0);
        headerBuf = headerBuf.subarray(0, bytesRead);
      } finally {
        fs.closeSync(fd);
      }
    }

    const detectedMime = detectImageMime(headerBuf);
    if (!detectedMime) {
      if (req.file.path && fs.existsSync(req.file.path)) {
        try {
          fs.unlinkSync(req.file.path);
        } catch {}
      }
      return res.status(400).json({
        success: false,
        message: 'Invalid image file: file content does not match JPEG, PNG, GIF, or WebP.'
      });
    }

    req.file.detectedMime = detectedMime;
    next();
  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {}
    }
    next(err);
  }
}

module.exports = imageGuard;
