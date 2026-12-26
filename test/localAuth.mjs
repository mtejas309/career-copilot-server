// Explicit local smoke test. Creates one synthetic user and retains it.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { encryptAuth } from '../../career_copilot_frontend/src/api/authEncryption.js';
import { authEnvelope } from '../src/lib/authEnvelope.js';

const db = new URL(process.env.DATABASE_URL);
assert.equal(db.hostname, '127.0.0.1');
assert.equal(db.search, '');
process.env.JWT_SECRET = randomUUID();
process.env.AI_PROVIDERS = '';
const { createApp } = await import('../src/index.js');
const { default: prisma } = await import('../src/lib/prisma.js');
const config = {
  AUTH_KEY_ID: 'smoke',
  AUTH_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({type:'pkcs8', format:'pem'}),
};
const account = { email: randomUUID() + '@example.invalid', password: randomUUID() + '\u00e9' };
const signup = { ...account, name: '\u0c24\u0c47\u0c1c\u0c38\u0c4d' };
async function run(mode) {
  const encryption = authEnvelope({ ...config, AUTH_ENCRYPTION_MODE: mode });
  const server = createApp({ encryption }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/api/auth/';
    const key = await (await fetch(base + 'public-key')).json();
    const post = (path, body) => fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (mode === 'optional') {
      const created = await post('signup', await encryptAuth(signup, key));
      assert.equal(created.status, 201);
      assert.equal((await created.json()).user.name, signup.name);
      assert.equal((await post('signup', await encryptAuth(signup, key))).status, 409);
      assert.equal((await post('login', await encryptAuth({ ...account, password: randomUUID() }, key))).status, 401);
    }
    assert.equal((await post('login', account)).status, mode === 'optional' ? 200 : 400);
    const body = await encryptAuth(account, key);
    const responses = await Promise.all([post('login', body), post('login', body)]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 400]);
    const { token } = await responses.find(r => r.ok).json();
    const me = await fetch(base + 'me', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).email, account.email);
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    const api = 'http://127.0.0.1:' + server.address().port + '/api/';
    const providers = await fetch(api + 'agents/providers', { headers });
    assert.equal(providers.status, 200);
    const capabilities = await providers.json();
    assert.equal(capabilities.providers.length, 5);
    assert.equal(capabilities.chatEnabled, false);
    assert.equal((await fetch(api + 'agents/daily-plan', { headers })).status, 503);
    assert.equal((await fetch(api + 'chat/message', {
      method: 'POST', headers, body: JSON.stringify({ content: 'Hello' }),
    })).status, 503);
    const saved = await fetch(api + 'profile', {
      method: 'PUT', headers, body: JSON.stringify({ skills: ['React', 'React'], dailyStudyHours: 2 }),
    });
    assert.equal(saved.status, 200);
    assert.ok(saved.headers.get('x-request-id'));
    const profile = await (await fetch(api + 'profile', { headers })).json();
    assert.deepEqual(profile.skills, ['React']);
    assert.equal(profile.dailyStudyHours, 2);
    assert.equal((await fetch(api + 'admin/users', { headers })).status, 403);
    for (const path of ['roadmap','resume/analysis']) {
      const empty = await fetch(api + path, { headers });
      assert.equal(empty.status, 200);
      assert.equal(await empty.json(), null);
    }
    assert.deepEqual(await (await fetch(api + 'chat/history', { headers })).json(), []);
    if (mode === 'required') {
      const createdAt = new Date();
      await prisma.chatMessage.createMany({ data: ['first', 'second'].map(content => ({
        userId: profile.userId, content, createdAt, role: 'user',
      })) });
      const page = await (await fetch(api + 'chat/history?page=2&limit=1', { headers })).json();
      assert.deepEqual(page.map(row => row.content), ['second']);
    }
    console.log(mode, 'passed including concurrent replay, JWT, profile, admin denial and empty states');
  } finally {
    server.close();
  }
}
try {
  await run('optional');
  await run('required');
} finally {
  await prisma.$disconnect();
}
