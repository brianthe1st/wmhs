const path      = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const express     = require('express');
const helmet      = require('helmet');
const cors        = require('cors');
const compression = require('compression');
const rateLimit   = require('express-rate-limit');
const jwt         = require('jsonwebtoken');
const fs          = require('fs');

const PROD = process.env.NODE_ENV === 'production';

// ── Fail fast on unsafe configuration ────────────────────────────────────────
if (!process.env.JWT_SECRET || (PROD && process.env.JWT_SECRET.length < 32)) {
  console.error('FATAL: JWT_SECRET must be set (at least 32 characters in production).');
  process.exit(1);
}

const authRouter          = require('./routes/auth');
const adminRouter         = require('./routes/admin');
const teacherRouter       = require('./routes/teacher');
const studentRouter       = require('./routes/student');
const calendarRouter      = require('./routes/calendar');
const announcementsRouter = require('./routes/announcements');
const metaRouter          = require('./routes/meta');
const filesRouter         = require('./routes/files');
const classroomRouter     = require('./routes/classroom');
const { getStatus }       = require('./utils/serverTime');

const app  = express();
const PORT = process.env.PORT || 4000;

// Behind Render / any reverse proxy, req.ip must be the real client for rate limiting.
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : (parseInt(process.env.TRUST_PROXY, 10) || 1));
app.disable('x-powered-by');

// ── Origins ──────────────────────────────────────────────────────────────────
const strip = (o) => String(o || '').trim().replace(/\/$/, '');
const allowedOrigins = [
  ...String(process.env.FRONTEND_URL || '').split(','),
  process.env.RENDER_EXTERNAL_URL,
].map(strip).filter(Boolean);

if (!PROD) allowedOrigins.push('http://localhost:3001', 'http://localhost:4000');
const frontendHosts = allowedOrigins.filter(o => /^https?:\/\//.test(o));

// ── Security headers ─────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-site' },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'", ...frontendHosts],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
}));

// ── CORS ─────────────────────────────────────────────────────────────────────
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);                 // same-origin / curl / server-to-server
    const o = strip(origin);
    if (allowedOrigins.includes(o)) return cb(null, true);
    return cb(null, false);                              // no CORS headers → browser blocks it
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}));

// ── Body parsing ─────────────────────────────────────────────────────────────
app.use(compression());

// API responses are user-specific and must not be stored by browsers/proxies.
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Authorization, Origin');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ── Rate limiting ────────────────────────────────────────────────────────────
const msg = (error) => ({ error });
const num = (v, d) => (parseInt(v, 10) > 0 ? parseInt(v, 10) : d);

// Temporary kill switch: set RATE_LIMIT_ENABLED=false in .env to turn off all API limits.
const RATE_LIMIT_ENABLED = String(process.env.RATE_LIMIT_ENABLED || 'true').toLowerCase() !== 'false';
const limit = (options) => (RATE_LIMIT_ENABLED ? rateLimit(options) : (req, res, next) => next());

const WINDOW = num(process.env.RATE_LIMIT_WINDOW_MINUTES, 15) * 60 * 1000;
const authUserId = (req) => {
  try {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return null;
    const decoded = jwt.verify(h.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    return decoded && decoded.id ? String(decoded.id) : null;
  } catch {
    return null;
  }
};

// Authenticated traffic is limited per user (so one busy classroom on shared Wi-Fi
// does not consume one IP bucket). Unauthenticated traffic remains IP-limited.
app.use('/api/', limit({
  windowMs: WINDOW,
  limit: num(process.env.RATE_LIMIT_MAX_REQUESTS_AUTH, 3000),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const uid = authUserId(req);
    return uid ? `user:${uid}` : `ip:${req.ip}`;
  },
  skip: (req) => req.path === '/health' || !authUserId(req),
  message: msg('Too many requests. Please wait a few minutes and try again.'),
}));
app.use('/api/', limit({
  windowMs: WINDOW,
  limit: num(process.env.RATE_LIMIT_MAX_REQUESTS, 1200),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${req.ip}`,
  skip: (req) => req.path === '/health' || !!authUserId(req),
  message: msg('Too many requests from this network. Please wait a few minutes and try again.'),
}));

// Per (ip + email): stops password guessing without locking out a classroom behind one IP.
const loginPerAccount = limit({
  windowMs: 15 * 60 * 1000,
  limit: num(process.env.LOGIN_RATE_LIMIT_MAX, 10),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login:${req.ip}|${String((req.body && req.body.email) || '').toLowerCase().slice(0, 120)}`,
  message: msg('Too many login attempts for this account. Please wait 15 minutes.'),
});
// Per IP: stops one machine spraying thousands of different emails.
const loginPerIp = limit({
  windowMs: 15 * 60 * 1000,
  limit: num(process.env.LOGIN_IP_RATE_LIMIT_MAX, 300),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login-ip:${req.ip}`,
  message: msg('Too many failed logins from this network. Please wait 15 minutes.'),
});
app.use('/api/auth/login', loginPerIp, loginPerAccount);
app.use('/api/auth/register', limit({
  windowMs: 60 * 60 * 1000,
  limit: num(process.env.REGISTER_RATE_LIMIT_MAX, 300),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `register:${req.ip}`,
  message: msg('Too many sign-ups from this network. Try again later.'),
}));
app.use('/api/auth/forgot', limit({
  windowMs: 60 * 60 * 1000,
  limit: num(process.env.FORGOT_RATE_LIMIT_MAX, 30),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `forgot:${req.ip}`,
  message: msg('Too many requests. Try again later.'),
}));

// ── API routes ───────────────────────────────────────────────────────────────
app.use('/api/auth',          authRouter);
app.use('/api/admin',         adminRouter);
app.use('/api/teacher',       teacherRouter);
app.use('/api/student',       studentRouter);
app.use('/api/calendar',      calendarRouter);
app.use('/api/announcements', announcementsRouter);
app.use('/api/meta',          metaRouter);
app.use('/api/classroom',     classroomRouter); // one classroom: header + roster (read-only)
app.use('/api/files',         filesRouter);     // authenticated downloads (no public /uploads)

app.get('/api/server-time', (req, res) => {
  const s = getStatus();
  res.json({ serverTime: s.serverTime, timezone: s.timezone });
});

app.get('/api/health', async (req, res) => {
  try {
    await require('./db/pool').query('SELECT 1');
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch (e) {
    res.status(503).json({ status: 'db_unavailable' });
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

// ── React frontend (production) ───────────────────────────────────────────────
if (PROD) {
  const buildPath = path.join(__dirname, '../../frontend/build');
  const indexHtml = path.join(buildPath, 'index.html');
  if (fs.existsSync(buildPath)) {
    app.use(express.static(buildPath, {
      index: false,
      fallthrough: true,
      setHeaders: (res, filePath) => {
        const rel = filePath.replace(/\\/g, '/');
        if (/(?:\/service-worker\.js|\/index\.html|\/asset-manifest\.json|\/manifest\.json)$/.test(rel)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (/\/static\//.test(rel)) {
          // CRA build emits fingerprinted filenames under /static/.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    }));

    app.get('*', (req, res) => {
      // Missing static assets must return a real 404 (not SPA HTML).
      if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Route not found.' });
      const ext = path.extname(req.path);
      if (ext && ext !== '.html') {
        return res.status(404).type('text/plain').send('Not found.');
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.sendFile(indexHtml);
    });
  } else {
    console.warn('Frontend build not found at', buildPath, '— run "npm run build".');
    app.get('/', (req, res) => res.status(404).send('Frontend build not found. Run "npm run build".'));
  }
}

// ── Error handler ────────────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (err.type === 'entity.too.large')    return res.status(413).json({ error: 'Request too large.' });
  if (err.code === 'LIMIT_FILE_SIZE')     return res.status(413).json({ error: `File too large. Max size: ${process.env.MAX_FILE_SIZE_MB || 10}MB.` });
  if (err.name === 'MulterError')         return res.status(400).json({ error: 'Upload failed.' });
  console.error('Unhandled error:', req.method, req.path, err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

process.on('unhandledRejection', (r) => console.error('Unhandled rejection:', r && r.message ? r.message : r));
process.on('uncaughtException', (e) => { console.error('Uncaught exception:', e); process.exit(1); });

if (require.main === module) {
  const server = app.listen(PORT, () => console.log(`WMHS API listening on :${PORT} (${PROD ? 'production' : 'development'})`));
  server.keepAliveTimeout = 65000;           // longer than most proxies' idle timeout
  server.headersTimeout = 66000;
  process.on('SIGTERM', () => {
    console.log('SIGTERM: draining…');
    server.close(() => require('./db/pool').end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 10000).unref();
  });
}

module.exports = app;
