/**
 * Cloudinary Storage & Asset Management Service
 * Mandatory in production (fails closed without silent local fallback).
 * Falls back to local disk storage only in development/test when Cloudinary is not configured.
 */

const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const path = require('path');

const isProd = process.env.NODE_ENV === 'production';

const isCloudinaryConfigured = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isProd && !isCloudinaryConfigured) {
  throw new Error('FATAL: Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are mandatory in production.');
}

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

async function uploadItemImage(file) {
  if (!file) {
    return { url: null, publicId: null };
  }

  if (isCloudinaryConfigured) {
    try {
      const uploadResult = await cloudinary.uploader.upload(file.path, {
        folder: 'cafe_emerald/items',
        use_filename: true,
        unique_filename: true,
        resource_type: 'image',
        transformation: [
          { width: 1000, height: 1000, crop: 'limit' },
          { quality: 'auto:good' },
          { fetch_format: 'auto' }
        ]
      });

      if (fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }

      return {
        url: uploadResult.secure_url,
        publicId: uploadResult.public_id
      };
    } catch (err) {
      if (fs.existsSync(file.path)) {
        try {
          fs.unlinkSync(file.path);
        } catch {}
      }
      if (isProd) {
        throw new Error(`Cloudinary upload failed in production: ${err.message}`);
      }
      throw err;
    }
  }

  if (isProd) {
    throw new Error('Cloudinary is required in production.');
  }

  return {
    url: `/uploads/${file.filename}`,
    publicId: null
  };
}

async function deleteItemImage(imageUrl, publicId) {
  if (!imageUrl && !publicId) return;

  if (isCloudinaryConfigured && (publicId || (imageUrl && imageUrl.includes('res.cloudinary.com')))) {
    try {
      let targetId = publicId;
      if (!targetId && imageUrl) {
        const matches = imageUrl.match(/\/upload\/(?:v\d+\/)?([^\.]+)/);
        if (matches && matches[1]) {
          targetId = matches[1];
        }
      }

      if (targetId) {
        await cloudinary.uploader.destroy(targetId);
      }
    } catch (err) {
      console.warn(`[Cloudinary] Asset deletion warning for ${imageUrl}:`, err.message);
    }
    return;
  }

  if (imageUrl && imageUrl.startsWith('/uploads/')) {
    try {
      const filename = path.basename(imageUrl);
      const localFilePath = path.join(__dirname, '../public/uploads', filename);
      if (fs.existsSync(localFilePath)) {
        fs.unlinkSync(localFilePath);
      }
    } catch (err) {
      console.warn(`[Local Disk] Failed to delete local asset ${imageUrl}:`, err.message);
    }
  }
}

module.exports = {
  isCloudinaryConfigured,
  uploadItemImage,
  deleteItemImage
};
