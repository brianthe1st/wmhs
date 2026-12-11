const multer = require('multer');
const crypto = require('crypto');
const path   = require('path');
const fs     = require('fs');
const storage = require('../storage');

// ── What is allowed ───────────────────────────────────────────────────────────
// The stored file's extension ALWAYS comes from this table (never from the client's
// file name), and the first bytes of the file must match the claimed type.
const ALLOWED_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/msword': 'doc',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

const SIGNATURES = {
  pdf:  [Buffer.from('%PDF')],
  jpg:  [Buffer.from([0xff, 0xd8, 0xff])],
  png:  [Buffer.from([0x89, 0x50, 0x4e, 0x47])],
  docx: [Buffer.from([0x50, 0x4b, 0x03, 0x04])],   // zip container
  pptx: [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  xlsx: [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  doc:  [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],   // old OLE container
};

const CONTENT_TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const MAX_SIZE = (parseInt(process.env.MAX_FILE_SIZE_MB, 10) || 10) * 1024 * 1024;
const STORAGE_MODE = (process.env.STORAGE_MODE || 'local').toLowerCase();
// On Render the container disk is wiped on every deploy: set UPLOAD_DIR to a mounted
// persistent disk, or use STORAGE_MODE=cloudinary / STORAGE_MODE=r2.
const UPLOAD_ROOT = storage.local.UPLOAD_ROOT;

let cloudinary = null;
let CloudinaryStorage = null;
if (STORAGE_MODE === 'cloudinary') {
  ({ v2: cloudinary } = require('cloudinary'));
  CloudinaryStorage = require('multer-storage-cloudinary');
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    console.warn('⚠️  WARNING: Cloudinary credentials missing. Uploads will fail.');
  }
  console.log('☁️  Storage: Cloudinary');
} else if (STORAGE_MODE === 'r2') {
  if (!storage.r2.isConfigured()) {
    console.warn('⚠️  WARNING: R2 credentials/config missing (R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET_NAME/R2_ENDPOINT). Uploads will fail.');
  }
  console.log(`🪣  Storage: Cloudflare R2 bucket ${process.env.R2_BUCKET_NAME || '(unset)'}`);
} else {
  storage.local.ensureRoot();
  console.log(`📁  Storage: local disk at ${UPLOAD_ROOT}`);
}

function makeStorage(subdir) {
  if (STORAGE_MODE === 'cloudinary') {
    return new CloudinaryStorage({
      cloudinary,
      folder: `wmhs_${subdir}`,
      allowedFormats: Object.values(ALLOWED_TYPES),
      filename: (req, file, cb) => cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`),
    });
  }
  // R2 and local both buffer the upload in memory first so we can verify magic bytes
  // before persisting. Max size is enforced by multer limits.
  if (STORAGE_MODE === 'r2') {
    return multer.memoryStorage();
  }
  const dir = path.join(UPLOAD_ROOT, subdir);
  fs.mkdirSync(dir, { recursive: true });
  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, dir),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.${ALLOWED_TYPES[file.mimetype]}`),
  });
}

const fileFilter = (req, file, cb) => {
  if (ALLOWED_TYPES[file.mimetype]) return cb(null, true);
  cb(new Error('File type not allowed. Allowed: PDF, PPTX, DOCX, XLSX, DOC, JPG, PNG.'), false);
};

function makeUploader(subdir) {
  const uploader = multer({ storage: makeStorage(subdir), fileFilter, limits: { fileSize: MAX_SIZE, files: 1 } });
  // Attach subdir so withFileType knows where to persist R2/local-buffered files.
  uploader._wmhsSubdir = subdir;
  return uploader;
}

const materialUpload   = makeUploader('materials');
const submissionUpload = makeUploader('submissions');

// Wrap multer so errors come back as a clean 400 and non-multipart requests pass through.
function runUpload(uploader, { optional = false } = {}) {
  return (req, res, next) => {
    if (optional && !req.is('multipart/form-data')) return next();
    uploader.single('file')(req, res, (err) => {
      if (!err) {
        // Carry subdir for R2 persistence in withFileType.
        if (req.file) req.file._wmhsSubdir = uploader._wmhsSubdir;
        return next();
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `File too large. Max size: ${process.env.MAX_FILE_SIZE_MB || 10}MB.` });
      }
      return res.status(400).json({ error: err.message || 'File upload failed.' });
    });
  };
}

function verifyMagicBuffer(buf, ext) {
  const sigs = SIGNATURES[ext] || [];
  return sigs.some(sig => buf.subarray(0, sig.length).equals(sig));
}

// After upload: check magic bytes, then persist/attach fileUrl + fileType.
// fileUrl values:
//   - local:  "local:<subdir>/<name>" (served only through authenticated /api/files route)
//   - cloud:  Cloudinary https URL (legacy/current)
//   - r2:     "r2:<object-key>" (private bucket; served only through authenticated /api/files route)
async function withFileType(req, res, next) {
  if (!req.file) return next();
  const ext = ALLOWED_TYPES[req.file.mimetype] || 'file';
  req.file.fileType = ext;

  // Cloudinary storage already persisted the file; keep legacy URL behavior.
  if (STORAGE_MODE === 'cloudinary') {
    req.file.fileUrl = req.file.path;
    req.file.storageProvider = 'cloudinary';
    return next();
  }

  try {
    if (STORAGE_MODE === 'r2') {
      const buf = req.file.buffer;
      if (!Buffer.isBuffer(buf) || !verifyMagicBuffer(buf, ext)) {
        return res.status(400).json({ error: `That file is not a real ${ext.toUpperCase()} file.` });
      }
      const subdir = req.file._wmhsSubdir || 'misc';
      const key = storage.makeObjectKey(subdir, req.file.originalname || `upload.${ext}`);
      const put = await storage.r2.putObject({
        key,
        body: buf,
        contentType: req.file.mimetype || CONTENT_TYPES[ext] || 'application/octet-stream',
        contentLength: req.file.size,
        originalName: req.file.originalname,
      });
      req.file.fileUrl = put.fileUrl;      // r2:<key>
      req.file.storageProvider = 'r2';
      req.file.storageKey = put.storageKey;
      // Free memory buffer reference
      req.file.buffer = undefined;
      return next();
    }

    // Local disk mode (existing behavior)
    const fh = await fs.promises.open(req.file.path, 'r');
    const buf = Buffer.alloc(8);
    await fh.read(buf, 0, 8, 0);
    await fh.close();
    const ok = verifyMagicBuffer(buf, ext);
    if (!ok) {
      await fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: `That file is not a real ${ext.toUpperCase()} file.` });
    }
    req.file.fileUrl = `local:${path.basename(path.dirname(req.file.path))}/${path.basename(req.file.path)}`;
    req.file.storageProvider = 'local';
    next();
  } catch (err) {
    console.error('Upload verification/storage error:', err.message);
    if (STORAGE_MODE === 'r2' && !storage.r2.isConfigured()) {
      return res.status(500).json({ error: 'File storage is not configured.' });
    }
    res.status(500).json({ error: 'Could not store the uploaded file.' });
  }
}

// Remove a stored file from any supported provider (local/cloudinary/r2).
// Safe to call during cleanup paths; errors are logged and swallowed.
async function removeStoredFile(fileUrl) {
  return storage.removeStoredFile(fileUrl);
}

// Absolute path for a stored local file, or null if it would escape the upload folder.
function resolveStoredFile(fileUrl) {
  return storage.local.resolvePath(fileUrl);
}

module.exports = {
  materialUpload, submissionUpload, runUpload, withFileType,
  removeStoredFile, resolveStoredFile, CONTENT_TYPES, ALLOWED_TYPES, STORAGE_MODE,
  storage,
};
