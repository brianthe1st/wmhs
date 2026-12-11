const path = require('path');
const crypto = require('crypto');
const local = require('./local');
const cloudinary = require('./cloudinary');
const r2 = require('./r2');

const STORAGE_MODE = (process.env.STORAGE_MODE || 'local').toLowerCase();

function detectProvider(fileUrl) {
  if (r2.isR2Ref(fileUrl)) return 'r2';
  if (local.isLocalRef(fileUrl)) return 'local';
  if (cloudinary.isCloudinaryUrl(fileUrl)) return 'cloudinary';
  return 'unknown';
}

function providerFor(fileUrl) {
  const p = detectProvider(fileUrl);
  if (p === 'r2') return r2;
  if (p === 'local') return local;
  if (p === 'cloudinary') return cloudinary;
  return null;
}

function status() {
  return {
    mode: STORAGE_MODE,
    local: { enabled: true, root: local.UPLOAD_ROOT },
    cloudinary: { enabled: cloudinary.isConfigured() },
    r2: { enabled: r2.isConfigured(), bucket: r2.config().bucket || null, endpointConfigured: Boolean(r2.config().endpoint) },
  };
}

function safeName(name) {
  return String(name || 'file').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'file';
}

function makeObjectKey(subdir, originalName) {
  const id = crypto.randomUUID();
  const base = safeName(originalName);
  return `wmhs/${subdir}/${id}-${base}`;
}

async function removeStoredFile(fileUrl) {
  if (!fileUrl) return { removed: false, reason: 'empty' };
  const provider = providerFor(fileUrl);
  if (!provider) {
    console.warn('[storage] unknown file reference, not removed:', String(fileUrl).slice(0, 80));
    return { removed: false, reason: 'unknown-provider' };
  }
  try {
    return await provider.remove(fileUrl);
  } catch (err) {
    // Never throw during cleanup paths; callers log/continue.
    console.error(`[storage:${provider.name}] remove failed:`, err.message);
    return { removed: false, reason: 'error', error: err.message };
  }
}

async function getDelivery(fileUrl) {
  const provider = providerFor(fileUrl);
  if (!provider) return null;
  if (provider === local) return local.getStream(fileUrl);
  if (provider === cloudinary) return cloudinary.getDelivery(fileUrl);
  if (provider === r2) return r2.getObject(fileUrl); // stream (backend-authorized)
  return null;
}

module.exports = {
  STORAGE_MODE,
  local,
  cloudinary,
  r2,
  detectProvider,
  providerFor,
  status,
  makeObjectKey,
  removeStoredFile,
  getDelivery,
};
