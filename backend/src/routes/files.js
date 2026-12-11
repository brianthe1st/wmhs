// Authenticated file downloads. Uploaded files are NEVER served from a public folder:
// every download goes through here and is checked against who is asking.
const express = require('express');
const path    = require('path');
const fs      = require('fs');
const pool    = require('../db/pool');
const { authenticate, requireAny } = require('../middleware/auth');
const { uuidParams } = require('../middleware/validate');
const { resolveStoredFile, CONTENT_TYPES, storage } = require('../middleware/upload');

const router = express.Router();
router.use(authenticate, requireAny);
uuidParams(router, 'id');

async function deliver(res, fileUrl, downloadName, fileType, { disposition = 'attachment' } = {}) {
  // Legacy Cloudinary / legacy external URL: preserve existing behavior (frontend opens returned URL).
  // This keeps backward compatibility for all existing Cloudinary-stored records.
  if (storage.cloudinary.isCloudinaryUrl(fileUrl) || (/^https:\/\//i.test(fileUrl || '') && !storage.r2.isR2Ref(fileUrl) && !storage.local.isLocalRef(fileUrl))) {
    return res.json({ url: fileUrl });
  }

  // Local disk (legacy/current)
  if (storage.local.isLocalRef(fileUrl)) {
    const abs = resolveStoredFile(fileUrl);
    if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'File not found (it may have been removed).' });
    const ext = path.extname(abs).slice(1).toLowerCase() || fileType;
    res.setHeader('Content-Type', CONTENT_TYPES[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(downloadName || 'download')}`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(abs, { dotfiles: 'deny' });
  }

  // R2 (private bucket): backend-authorized streaming (no public URLs).
  if (storage.r2.isR2Ref(fileUrl)) {
    if (!storage.r2.isConfigured()) {
      console.error('[files] R2 object referenced but R2 is not configured');
      return res.status(503).json({ error: 'File storage is temporarily unavailable.' });
    }
    const obj = await storage.r2.getObject(fileUrl);
    if (!obj) return res.status(404).json({ error: 'File not found (it may have been removed).' });
    const ext = (String(fileType || path.extname(downloadName || '')).replace(/^\./, '').toLowerCase()) || '';
    res.setHeader('Content-Type', obj.contentType || CONTENT_TYPES[ext] || 'application/octet-stream');
    if (obj.contentLength != null) res.setHeader('Content-Length', String(obj.contentLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(downloadName || 'download')}`);
    res.setHeader('Cache-Control', 'private, no-store');
    // Node/undici stream may be a web stream or node stream; handle both.
    if (obj.stream && typeof obj.stream.pipe === 'function') {
      return obj.stream.pipe(res);
    }
    if (obj.stream && typeof obj.stream.getReader === 'function') {
      const { Readable } = require('stream');
      return Readable.fromWeb(obj.stream).pipe(res);
    }
    // Fallback: buffer
    const chunks = [];
    for await (const chunk of obj.stream) chunks.push(Buffer.from(chunk));
    return res.send(Buffer.concat(chunks));
  }

  // Unknown/unsupported reference
  return res.status(404).json({ error: 'File not found (unsupported storage reference).' });
}

// GET /api/files/materials/:id
router.get('/materials/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT mat.file_url, mat.file_name, mat.file_type, mat.class_id, m.teacher_id
         FROM materials mat JOIN modules m ON m.id = mat.module_id
        WHERE mat.id = $1`, [req.params.id]);
    const f = rows[0];
    if (!f) return res.status(404).json({ error: 'File not found.' });
    const u = req.user;
    const allowed = u.role === 'admin'
      || (u.role === 'teacher' && f.teacher_id === u.id)
      || (u.role === 'student' && f.class_id === u.class_id);
    if (!allowed) return res.status(403).json({ error: 'You do not have access to this file.' });
    await deliver(res, f.file_url, f.file_name, f.file_type);
  } catch (err) {
    console.error('File download error:', err.message);
    res.status(500).json({ error: 'Could not download file.' });
  }
});

// GET /api/files/submissions/:id  — a student's attached file
router.get('/submissions/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.file_url, s.file_name, s.file_type, s.student_id, m.teacher_id
         FROM submissions s
         JOIN work_items w ON w.id = s.work_item_id
         JOIN modules m ON m.id = w.module_id
        WHERE s.id = $1`, [req.params.id]);
    const f = rows[0];
    if (!f || !f.file_url) return res.status(404).json({ error: 'File not found.' });
    const u = req.user;
    const allowed = u.role === 'admin'
      || (u.role === 'teacher' && f.teacher_id === u.id)
      || (u.role === 'student' && f.student_id === u.id);
    if (!allowed) return res.status(403).json({ error: 'You do not have access to this file.' });
    await deliver(res, f.file_url, f.file_name, f.file_type);
  } catch (err) {
    console.error('File download error:', err.message);
    res.status(500).json({ error: 'Could not download file.' });
  }
});

module.exports = router;
