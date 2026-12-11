let cloudinary = null;

function getClient() {
  if (cloudinary) return cloudinary;
  ({ v2: cloudinary } = require('cloudinary'));
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  return cloudinary;
}

function isConfigured() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

function isCloudinaryUrl(fileUrl) {
  return typeof fileUrl === 'string' && /^https?:\/\/res\.cloudinary\.com\//i.test(fileUrl);
}

// Stored value is the Cloudinary secure URL (legacy/current format).
// For deletion we need the public_id; for raw resources Cloudinary URLs include it after /upload/(vNN/)?.
function publicIdFromUrl(fileUrl) {
  if (!isCloudinaryUrl(fileUrl)) return null;
  try {
    const u = new URL(fileUrl);
    const m = u.pathname.match(/\/upload\/(?:v\d+\/)?(.+)$/);
    if (!m) return null;
    // keep extension for raw assets where public_id may include it; Cloudinary destroy is tolerant
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

async function remove(fileUrl) {
  const publicId = publicIdFromUrl(fileUrl);
  if (!publicId) return { removed: false, reason: 'not-cloudinary' };
  if (!isConfigured()) {
    console.warn('[storage:cloudinary] cannot delete object; Cloudinary credentials missing');
    return { removed: false, reason: 'not-configured' };
  }
  const client = getClient();
  // Try raw first (pdf/doc/xlsx uploads are typically raw), then auto/image as fallback.
  for (const resourceType of ['raw', 'image', 'video']) {
    try {
      const res = await client.uploader.destroy(publicId, { resource_type: resourceType, invalidate: false });
      if (res && (res.result === 'ok' || res.result === 'not found')) {
        return { removed: res.result === 'ok', reason: res.result, resourceType };
      }
    } catch (err) {
      // try next resource type
      if (resourceType === 'video') throw err;
    }
  }
  return { removed: false, reason: 'unknown' };
}

// Delivery remains backward-compatible: frontend already opens returned {url}.
async function getDelivery(fileUrl) {
  if (!isCloudinaryUrl(fileUrl)) return null;
  return { type: 'url', url: fileUrl };
}

module.exports = {
  name: 'cloudinary',
  getClient,
  isConfigured,
  isCloudinaryUrl,
  publicIdFromUrl,
  remove,
  getDelivery,
};
