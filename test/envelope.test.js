const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, randomUUID, webcrypto: { subtle } } = require('node:crypto');
const { authEnvelope } = require('../src/lib/authEnvelope');
const { createApp } = require('../src/index');
const now = Date.now();
function pem() {
  return generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
}
const env = { AUTH_ENCRYPTION_MODE: 'optional', AUTH_KEY_ID: 'current', AUTH_PRIVATE_KEY: pem() };
const fields = { email: 'test@example.invalid', password: randomUUID() };
const base64 = bytes => Buffer.from(bytes).toString('base64');

async function seal(key, extra = {}, raw) {
  const rsa = await subtle.importKey('spki', Buffer.from(key.publicKey.split('\n').slice(1,-2).join(''), 'base64'),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['wrapKey']);
  const aes = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = raw ?? Buffer.from(JSON.stringify({ ...fields, timestamp: now, requestId: randomUUID(), ...extra }));
  return {
    keyId: key.keyId, iv: base64(iv),
    encryptedKey: base64(await subtle.wrapKey('raw', aes, rsa, 'RSA-OAEP')),
    encryptedData: base64(await subtle.encrypt({ name: 'AES-GCM', iv }, aes, data)),
  };
}

function harness(config = env, claim = async () => true, clock = () => now) {
  const api = authEnvelope(config, claim, clock);
  const res = { set() {}, status(code) { return { json: () => code }; }, json: obj => obj };
  return {
    key: api.publicKey({}, res),
    async login(body) {
      const req = { body };
      return api.credentials(['email','password'])(req, res, () => req.body);
    },
  };
}

test('modes, metadata removal and invalid startup configuration', async () => {
  const optional = harness();
  const disabled = harness({});
  const required = harness({ ...env, AUTH_ENCRYPTION_MODE: 'required' });
  const valid = await seal(optional.key);
  assert.equal(disabled.key, 503);
  assert.equal(await disabled.login(valid), 400);
  assert.deepEqual(await disabled.login(fields), fields);
  assert.deepEqual(await optional.login(fields), fields);
  assert.equal(await required.login(fields), 400);
  assert.deepEqual(await required.login(valid), fields);
  for (const api of [optional, required, disabled]) {
    assert.equal(await api.login({ ...valid, ...fields }), 400);
  }
  assert.throws(() => harness({ ...env, AUTH_PRIVATE_KEY: '' }));
  assert.throws(() => harness({ ...env, AUTH_ENCRYPTION_MODE: 'typo' }));
});

test('malformed input, modified ciphertext or tag and invalid plaintext never reserve IDs', async () => {
  let claims = 0;
  const api = harness(env, async () => ++claims);
  const valid = await seal(api.key);
  for (const i of [0, -1]) {
    const bytes = Buffer.from(valid.encryptedData, 'base64');
    bytes[i < 0 ? bytes.length - 1 : i] ^= 1;
    assert.equal(await api.login({ ...valid, encryptedData: base64(bytes) }), 400);
  }
  for (const patch of [{ keyId: 'unknown' }, { iv: 'AA==' }, { iv: valid.iv + ' ' },
    { encryptedKey: 'AA==' }, { encryptedData: 'AA==' }, { iv: null }, { extra: 1 }]) {
    assert.equal(await api.login({ ...valid, ...patch }), 400);
  }
  for (const extra of [{ timestamp: now + 120001 }, { timestamp: now - 120001 },
    { timestamp: String(now) }, { requestId: 'bad' }, { name: 'extra' }, { password: 1 }]) {
    assert.equal(await api.login(await seal(api.key, extra)), 400);
  }
  for (const raw of [Buffer.from([255]), Buffer.from('{')]) {
    assert.equal(await api.login(await seal(api.key, {}, raw)), 400);
  }
  assert.equal(claims, 0);
});

test('clock boundaries, previous key expiry, replay and storage failure', async () => {
  let time = now;
  const ids = new Set();
  const old = harness();
  const config = { ...env, AUTH_KEY_ID: 'next', AUTH_PRIVATE_KEY: pem(),
    AUTH_PREVIOUS_KEY_ID: env.AUTH_KEY_ID, AUTH_PREVIOUS_PRIVATE_KEY: env.AUTH_PRIVATE_KEY,
    AUTH_PREVIOUS_UNTIL_MS: String(now + 1000) };
  const api = harness(config, async id => !ids.has(id) && !!ids.add(id), () => time);
  assert.equal(api.key.keyId, 'next');
  for (const timestamp of [now + 120000, now - 120000]) {
    assert.deepEqual(await api.login(await seal(old.key, { timestamp })), fields);
  }
  const requestId = randomUUID();
  assert.deepEqual(await api.login(await seal(old.key, { requestId })), fields);
  assert.equal(await api.login(await seal(api.key, { requestId })), 400);
  time += 1000;
  assert.equal(await api.login(await seal(old.key)), 400);
  const down = harness(env, async () => { throw new Error(); });
  assert.equal(await down.login(await seal(old.key)), 503);
});

test('HTTP key contract, CORS, size and shared auth rate limits', async t => {
  const server = createApp({ encryption: authEnvelope(env) }).listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/auth/';
  const origin = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',')[0].trim();
  const r = await fetch(url + 'public-key', { headers: { origin } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(await r.json(), harness().key);
  const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal((await post('login', 'x'.repeat(25000))).status, 413);
  for (let i = 0; i < 14; i++) {
    const response = await post('login', i ? '{}' : '{');
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Invalid authentication request' });
  }
  assert.equal((await post('signup', '{}')).status, 429);
});

test('Render production web service recognizes HTTPS and credentialed preflight', async t => {
  const { settings } = require('../src/config');
  const origin = 'https://example.vercel.app';
  const vars = { NODE_ENV: 'production', RENDER: 'true', RENDER_SERVICE_TYPE: 'web', CORS_ORIGINS: origin };
  const config = settings(vars);
  assert.equal(config.proxy, 1);
  assert.equal(settings(vars, true).proxy, undefined);
  assert.equal(settings({ ...vars, RENDER_SERVICE_TYPE: 'worker' }).proxy, undefined);
  assert.equal(settings({ ...vars, TRUSTED_PROXY_IP: '192.0.2.1' }).proxy, '192.0.2.1');
  const server = createApp({ config, encryption: authEnvelope(env) }).listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/auth/';
  const headers = { Origin: origin, 'X-Forwarded-Proto': 'https' };
  assert.equal((await fetch(base + 'public-key', { headers })).status, 200);
  assert.equal((await fetch(base + 'public-key', { headers: { 'X-Forwarded-Proto': 'http' } })).status, 403);
  const response = await fetch(base + 'login', { method: 'OPTIONS', headers: {
    ...headers, 'Access-Control-Request-Method': 'POST',
  } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});

test('production auth accepts forwarded HTTPS only from the configured proxy', async t => {
  const saved = { NODE_ENV: process.env.NODE_ENV, TRUSTED_PROXY_IP: process.env.TRUSTED_PROXY_IP };
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.NODE_ENV = 'production';
  for (const trusted of [false, true]) {
    if (trusted) process.env.TRUSTED_PROXY_IP = '127.0.0.1';
    else delete process.env.TRUSTED_PROXY_IP;
    const server = createApp({ encryption: authEnvelope(env) }).listen(0, '127.0.0.1');
    await require('node:events').once(server, 'listening');
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port + '/api/auth/public-key';
    assert.equal((await fetch(url)).status, 403);
    const r = await fetch(url, { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(r.status, trusted ? 200 : 403);
  }
});
