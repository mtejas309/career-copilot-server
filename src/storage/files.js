const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { HttpError, check } = require('../lib/http');

function configure(env = process.env) {
  if (env.FILE_STORAGE === 'postgres') return { store: 'postgres' };
  if (env.FILE_STORAGE) throw new Error('Unsupported FILE_STORAGE');
  const [bucket, accessKeyId, secretAccessKey, account] =
    ['R2_BUCKET','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','CLOUDFLARE_ACCOUNT_ID'].map(k => env[k]?.trim());
  if (!bucket && !accessKeyId && !secretAccessKey && env.NODE_ENV !== 'production') return null;
  if (!/^[a-f0-9]{32}$/i.test(account || '') || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket || '') ||
      !accessKeyId || !secretAccessKey) throw new Error('Incomplete private R2 configuration');
  return { bucket, account, client: new S3Client({
    region: 'auto', endpoint: 'https://' + account + '.r2.cloudflarestorage.com',
    forcePathStyle: true, credentials: { accessKeyId, secretAccessKey }, maxAttempts: 2,
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  }) };
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const unavailable = () => new HttpError(503, 'Private storage unavailable');
const root = () => path.resolve(process.env.PRIVATE_FILES_DIR || 'uploads/managed');
const validKey = /^\d+\/(resume|document)\/[a-f0-9-]{36}\.(pdf|txt|docx)$/;
function validate(meta) {
  if (!meta || !validKey.test(meta.key) || !['local','r2','postgres'].includes(meta.store)) throw unavailable();
}
function target(meta, config) {
  validate(meta);
  if (meta.store !== 'r2' || !config || meta.bucket !== config.bucket || meta.account !== config.account) throw unavailable();
  return { Bucket: config.bucket, Key: meta.key };
}
const send = (config, command) => config.client.send(command, { abortSignal: AbortSignal.timeout(20000) });

function metadata(userId, type, name, bytes, config) {
  const key = userId + '/' + type + '/' + randomUUID() + path.extname(name).toLowerCase();
  const location = config?.store === 'postgres' ? { store: 'postgres' } :
    config ? { store: 'r2', bucket: config.bucket, account: config.account } : { store: 'local' };
  const meta = { ...location, key, name, size: bytes.length, sha256: digest(bytes) };
  validate(meta);
  return meta;
}

async function put(meta, bytes, config) {
  validate(meta);
  if (meta.store === 'postgres') {
    if (config?.store !== 'postgres') throw unavailable();
    await require('../lib/prisma').privateFile.create({
      data: { key: meta.key, data: bytes }, select: { key: true },
    });
    return;
  }
  if (meta.store === 'local') {
    const file = path.join(root(), meta.key);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    return fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  await send(config, new PutObjectCommand({ ...target(meta, config), Body: bytes,
    ContentType: 'application/octet-stream', CacheControl: 'private, no-store',
    ContentDisposition: 'attachment; filename="file' + path.extname(meta.key) + '"' }));
}

async function read(meta, config) {
  validate(meta);
  let bytes;
  if (meta.store === 'postgres') {
    const row = await require('../lib/prisma').privateFile.findUnique({ where: { key: meta.key } });
    if (!row) throw unavailable();
    bytes = Buffer.from(row.data);
  } else bytes = meta.store === 'local' ? await fs.readFile(path.join(root(), meta.key)) :
    Buffer.from(await (await send(config, new GetObjectCommand(target(meta, config)))).Body.transformToByteArray());
  if (digest(bytes) !== meta.sha256) throw unavailable();
  return bytes;
}

async function remove(meta, config) {
  validate(meta);
  if (meta.store === 'postgres') {
    return require('../lib/prisma').privateFile.deleteMany({ where: { key: meta.key } });
  }
  if (meta.store === 'r2') return send(config, new DeleteObjectCommand(target(meta, config)));
  await fs.unlink(path.join(root(), meta.key)).catch(err => { if (err.code !== 'ENOENT') throw err; });
}

async function download(meta, userId, type, config = configure()) {
  check(meta && meta.key.startsWith(userId + '/' + type + '/'), 404, 'Original file unavailable');
  try {
    if (meta.store !== 'r2') return { bytes: await read(meta, config), name: meta.name };
    const url = await getSignedUrl(config.client, new GetObjectCommand({
      ...target(meta, config), ResponseContentDisposition: 'attachment; filename="' + type + path.extname(meta.key) + '"',
    }), { expiresIn: 60 });
    return { url, expiresIn: 60 };
  } catch { throw unavailable(); }
}

module.exports = { configure, metadata, read, put, remove, download, digest };
