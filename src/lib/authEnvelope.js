const { failure } = require('./http');
const { createPrivateKey, createPublicKey, privateDecrypt, createDecipheriv, constants } = require('node:crypto');

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const envelope = ['keyId', 'encryptedKey', 'iv', 'encryptedData'];

function check(ok) {
  if (!ok) throw new Error('Invalid authentication request');
}

function exact(body, fields) {
  return body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).length === fields.length && fields.every(k => Object.hasOwn(body, k));
}

function decode(value, max) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 4 * Math.ceil(max / 3));
  const bytes = Buffer.from(value, 'base64');
  check(bytes.length <= max && bytes.toString('base64') === value);
  return bytes;
}

function loadKey(id, pem) {
  check(typeof id === 'string' && idPattern.test(id));
  const key = createPrivateKey(pem);
  check(key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength >= 2048);
  return key;
}

function configuration(env, now) {
  const mode = env.AUTH_ENCRYPTION_MODE ?? 'disabled';
  if (mode === 'disabled') return { mode };
  try {
    check(['optional', 'required'].includes(mode));
    const keyId = env.AUTH_KEY_ID;
    const current = loadKey(keyId, env.AUTH_PRIVATE_KEY);
    const publicKey = createPublicKey(current).export({ type: 'spki', format: 'pem' });
    const keys = new Map([[keyId, { key: current, until: Infinity }]]);
    const { AUTH_PREVIOUS_KEY_ID: id, AUTH_PREVIOUS_PRIVATE_KEY: pem, AUTH_PREVIOUS_UNTIL_MS: end } = env;
    if (id !== undefined || pem !== undefined || end !== undefined) {
      const until = Number(end);
      check(id !== keyId && Number.isSafeInteger(until) && until > 0 && until <= now + 300000);
      if (until > now) keys.set(id, { key: loadKey(id, pem), until });
    }
    return { mode, keys, publication: { keyId, algorithm: 'RSA-OAEP-256', publicKey } };
  } catch {
    throw new Error('Invalid authentication encryption configuration');
  }
}

function decrypt(body, keys, now) {
  check(exact(body, envelope) && envelope.every(k => typeof body[k] === 'string'));
  const entry = keys.get(body.keyId);
  check(entry && now < entry.until);
  const size = Math.ceil(entry.key.asymmetricKeyDetails.modulusLength / 8);
  const wrapped = decode(body.encryptedKey, size);
  const iv = decode(body.iv, 12);
  const data = decode(body.encryptedData, 8192 + 16);
  check(wrapped.length === size && iv.length === 12 && data.length > 16);
  const secret = privateDecrypt({
    key: entry.key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
  }, wrapped);
  try {
    check(secret.length === 32);
    const cipher = createDecipheriv('aes-256-gcm', secret, iv, { authTagLength: 16 });
    cipher.setAuthTag(data.subarray(-16));
    const bytes = Buffer.concat([cipher.update(data.subarray(0, -16)), cipher.final()]);
    try {
      // Preserve a leading BOM so JSON.parse rejects it.
      return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
    } finally {
      bytes.fill(0);
    }
  } finally {
    secret.fill(0);
  }
}

async function reserve(requestId) {
  const prisma = require('./prisma');
  // PostgreSQL arbitrates concurrent inserts across all instances and key IDs.
  const [, count] = await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM auth_request_ids WHERE request_id IN (
      SELECT request_id FROM auth_request_ids
      WHERE received_at < clock_timestamp() - interval '301 seconds'
      ORDER BY received_at LIMIT 100 FOR UPDATE SKIP LOCKED
    )`,
    prisma.$executeRaw`INSERT INTO auth_request_ids (request_id, received_at)
      VALUES (${requestId}::uuid, clock_timestamp()) ON CONFLICT DO NOTHING`,
  ]);
  return count === 1;
}

function authEnvelope(env = process.env, claim = reserve, clock = Date.now) {
  const config = configuration(env, clock());
  const unavailable = res => failure(res, 503, 'Authentication service unavailable');
  const reject = res => failure(res, 400, 'Invalid authentication request');
  return {
    mode: config.mode,
    publicKey(_req, res) {
      res.set('Cache-Control', 'no-store');
      return config.publication ? res.json(config.publication) : unavailable(res);
    },
    credentials(fields) {
      return async (req, res, next) => {
        const body = req.body;
        if (config.mode !== 'required' && exact(body, fields) &&
            fields.every(k => typeof body[k] === 'string')) return next();
        if (config.mode === 'disabled') return reject(res);
        let data;
        try {
          const now = clock();
          data = decrypt(body, config.keys, now);
          check(exact(data, [...fields, 'timestamp', 'requestId']));
          check(fields.every(k => typeof data[k] === 'string'));
          check(Number.isSafeInteger(data.timestamp) && Math.abs(data.timestamp - now) <= 120000);
          check(typeof data.requestId === 'string' && uuid.test(data.requestId));
        } catch {
          return reject(res);
        }
        try {
          if (!await claim(data.requestId)) return reject(res);
        } catch {
          return unavailable(res);
        }
        req.body = Object.fromEntries(fields.map(k => [k, data[k]]));
        return next();
      };
    },
  };
}

module.exports = { authEnvelope };
