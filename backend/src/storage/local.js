const path = require('path');
const fs = require('fs');

const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));

function ensureRoot() {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}

function isLocalRef(fileUrl) {
  return typeof fileUrl === 'string' && fileUrl.startsWith('local:');
}

function resolvePath(fileUrl) {
  if (!isLocalRef(fileUrl)) return null;
  const abs = path.resolve(UPLOAD_ROOT, fileUrl.slice('local:'.length));
  return abs.startsWith(UPLOAD_ROOT + path.sep) ? abs : null;
}

async function remove(fileUrl) {
  const abs = resolvePath(fileUrl);
  if (!abs) return { removed: false, reason: 'not-local' };
  try {
    await fs.promises.unlink(abs);
    return { removed: true };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { removed: false, reason: 'missing' };
    throw err;
  }
}

async function getStream(fileUrl) {
  const abs = resolvePath(fileUrl);
  if (!abs) return null;
  try {
    await fs.promises.access(abs, fs.constants.R_OK);
  } catch {
    return null;
  }
  return { type: 'file', path: abs };
}

module.exports = {
  name: 'local',
  UPLOAD_ROOT,
  ensureRoot,
  isLocalRef,
  resolvePath,
  remove,
  getStream,
};
