/**
 * Applies Cloudinary responsive thumbnail transformations when the URL is hosted on res.cloudinary.com.
 */
export function getOptimizedImageUrl(url, width = 480) {
  if (!url || typeof url !== 'string') return '';
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', `/upload/w_${width},h_${width},c_fill,f_auto,q_auto/`);
  }
  return url;
}
