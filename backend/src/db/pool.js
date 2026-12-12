const { loadEnv } = require('../utils/env');
loadEnv();
const { Pool } = require('pg');

const isProd = process.env.NODE_ENV === 'production';
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('⚠️ DATABASE_URL is not set. Falling back to individual DB_* variables.');
}

const poolConfig = connectionString
  ? { connectionString }
  : {
      host:     process.env.DB_HOST     || 'localhost',
      port:     parseInt(process.env.DB_PORT || '5432', 10),
      database: process.env.DB_NAME     || 'wmhs_db',
      user:     process.env.DB_USER     || 'wmhs_user',
      password: process.env.DB_PASSWORD || '',
    };

function parseUrlMeta(url) {
  if (!url) return { isNeon: false, sslMode: null };
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase() || null;
    return {
      isNeon: host === 'neon.tech' || host.endsWith('.neon.tech'),
      sslMode,
    };
  } catch {
    return { isNeon: false, sslMode: null };
  }
}

// DB_SSL=false     → no TLS (local Postgres only; ignored if URL requires SSL such as Neon)
// DB_SSL=strict    → TLS with certificate verification (recommended; default for Neon)
// DB_SSL=no-verify → TLS without certificate verification (self-signed managed hosts)
function sslConfig() {
  const dbSsl = String(process.env.DB_SSL || '').trim().toLowerCase();
  const { isNeon, sslMode } = parseUrlMeta(connectionString);
  const urlRequiresSsl = isNeon || ['require', 'verify-ca', 'verify-full'].includes(sslMode);

  if (dbSsl === 'false' && !urlRequiresSsl) return false;
  if (dbSsl === 'strict') return { rejectUnauthorized: true };
  if (dbSsl === 'no-verify') return { rejectUnauthorized: false };
  if (isNeon || sslMode === 'verify-full' || sslMode === 'verify-ca') {
    return { rejectUnauthorized: true };
  }
  if (isProd || urlRequiresSsl) return { rejectUnauthorized: false };
  return false;
}

const pool = new Pool({
  ...poolConfig,
  max: parseInt(process.env.DB_POOL_MAX || '20', 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: parseInt(process.env.DB_CONNECT_TIMEOUT_MS || '10000', 10),
  statement_timeout: 15000,          // a runaway query can never hold a connection for long
  ssl: sslConfig(),
});

// IMPORTANT: without this handler, a database restart emits an unhandled 'error'
// event on an idle connection and the whole Node process crashes.
pool.on('error', (err) => {
  console.error('Postgres pool error (connection will be replaced):', err.message);
});

// Test connection on startup
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Database connection failed!');
    console.error('   Error Code:', err.code);
    console.error('   Message:   ', err.message);
    if (connectionString) {
      console.error('   URL used:  ', connectionString.replace(/:([^:@]+)@/, ':****@'));
    }
    return;
  }
  release();
  console.log('✅ Database connected successfully.');
});

module.exports = pool;
