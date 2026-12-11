let s3Client = null;
let presigner = null;

function config() {
  return {
    accountId: process.env.R2_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    bucket: process.env.R2_BUCKET_NAME || '',
    endpoint: process.env.R2_ENDPOINT || '',
  };
}

function isConfigured() {
  const c = config();
  return Boolean(c.accessKeyId && c.secretAccessKey && c.bucket && c.endpoint);
}

function isR2Ref(fileUrl) {
  return typeof fileUrl === 'string' && fileUrl.startsWith('r2:');
}

function keyFromRef(fileUrl) {
  if (!isR2Ref(fileUrl)) return null;
  const key = fileUrl.slice('r2:'.length).trim();
  if (!key) return null;
  // Safety: never allow path traversal / absolute-ish keys
  if (key.includes('\\') || key.includes('..') || key.startsWith('/')) return null;
  return key;
}

function makeRef(key) {
  return `r2:${key}`;
}

async function getClient() {
  if (s3Client) return s3Client;
  // Lazy require so existing deployments without the R2 SDK installed are unaffected
  // until STORAGE_MODE=r2 is actually used.
  const { S3Client } = require('@aws-sdk/client-s3');
  const c = config();
  s3Client = new S3Client({
    region: 'auto',
    endpoint: c.endpoint,
    credentials: {
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
    },
    forcePathStyle: true,
  });
  return s3Client;
}

async function putObject({ key, body, contentType, contentLength, originalName }) {
  const { PutObjectCommand } = require('@aws-sdk/client-s3');
  const client = await getClient();
  const c = config();
  await client.send(new PutObjectCommand({
    Bucket: c.bucket,
    Key: key,
    Body: body,
    ContentType: contentType || 'application/octet-stream',
    ContentLength: contentLength,
    Metadata: originalName ? { originalname: encodeURIComponent(originalName).slice(0, 1000) } : undefined,
  }));
  return { fileUrl: makeRef(key), storageKey: key };
}

async function getObject(fileUrl) {
  const key = keyFromRef(fileUrl);
  if (!key) return null;
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const client = await getClient();
  const c = config();
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: c.bucket, Key: key }));
    return {
      type: 'stream',
      stream: res.Body,
      contentType: res.ContentType || null,
      contentLength: res.ContentLength ?? null,
    };
  } catch (err) {
    if (err && (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404)) return null;
    throw err;
  }
}

async function remove(fileUrl) {
  const key = keyFromRef(fileUrl);
  if (!key) return { removed: false, reason: 'not-r2' };
  if (!isConfigured()) {
    console.warn('[storage:r2] cannot delete object; R2 not configured');
    return { removed: false, reason: 'not-configured' };
  }
  const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const client = await getClient();
  const c = config();
  await client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
  return { removed: true };
}

module.exports = {
  name: 'r2',
  config,
  isConfigured,
  isR2Ref,
  keyFromRef,
  makeRef,
  putObject,
  getObject,
  remove,
};
