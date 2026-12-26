// Explicit loopback-only integration. The transaction rolls back the synthetic fixtures.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
assert.equal(new URL(process.env.DATABASE_URL).search, '');
process.env.JWT_SECRET = randomUUID();
process.env.AI_PROVIDERS = '';
// Never send original test uploads to an account bucket.
process.env.NODE_ENV = 'test';
for (const key of ['R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) delete process.env[key];
const temp = require('node:fs').mkdtempDisposableSync(require('node:path').join(require('node:os').tmpdir(), 'career-fixture-'));
process.env.PRIVATE_FILES_DIR = temp.path;
const db = require('../src/lib/prisma');
const rollback = new Error('rollback fixtures');

async function run(tx) {
  const create = () => tx.user.create({ data: {
    name: 'Document test', email: randomUUID() + '@example.invalid', passwordHash: randomUUID(),
  } });
  const owner = await create();
  const other = await create();
  const client = new Proxy(tx, { get(target, key) {
    if (key === '$transaction') return operation => Array.isArray(operation) ? Promise.all(operation) : operation(tx);
    return target[key];
  } });
  require.cache[require.resolve('../src/lib/prisma')].exports = client;
  for (const user of [owner, other]) {
    const row = await tx.authSession.create({ data: { userId: user.id, expiresAt: new Date(Date.now()+600000) } });
    const { sign } = require('../src/services/sessions');
    user.token = sign(row, 'access');
    user.refresh = sign(row, 'refresh');
  }
  const ai = require('../src/lib/modelRouter');
  const encode = async () => ({ provider: 'fixture', model: 'v1', vector: [1, 0] });
  ai.embed = encode;
  ai.generateGrounded = async () => ({ provider: 'fixture',
    text: JSON.stringify({ answer: 'Review SQL', citations: [{ id: 1, quote: 'SQL' }] }) });
  const { readTools } = require('../mcp/executor');
  const { chatTools } = require('../mcp/registry');
  const userId = owner.id;
  await tx.profile.create({ data: { userId, skills: ['SQL'], interests: [] } });
  await tx.resume.create({ data: { userId, rawText: 'private', analysisJson: { missingSkills: ['Indexing'] } } });
  await tx.roadmap.create({ data: { userId, goal: 'SQL', title: 'Plan', duration: 1,
    weeks: { create: { weekNumber: 1, theme: 'SQL', resources: [], goals: { create: { title: 'Read' } } } } } });
  await tx.chatMessage.create({ data: { userId, role: 'user', content: 'Study SQL' } });
  const [profile, resume, gaps, progress, history] = await readTools(userId, chatTools);
  assert.deepEqual(profile.skills, ['SQL']);
  assert.deepEqual(resume.skillGaps, ['Indexing']);
  assert.equal(Object.hasOwn(resume, 'rawText'), false);
  assert.deepEqual(gaps, { skillGaps: ['Indexing'] });
  assert.deepEqual(progress.pendingGoals, ['Read']);
  assert.deepEqual(history.recentQuestions, ['Study SQL']);
  const isolated = await readTools(other.id, chatTools);
  assert.ok(isolated.slice(0, 4).every(result => result.error));
  assert.deepEqual(isolated[4].recentQuestions, []);
  const { processOne } = require('../src/rag/worker');
  const { createApp } = require('../src/index');
  const encryption = process.argv.includes('--journey') ? require('../src/lib/authEnvelope').authEnvelope({
    AUTH_KEY_ID: 'journey', AUTH_ENCRYPTION_MODE: 'required',
    AUTH_PRIVATE_KEY: require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }) : undefined;
  const server = createApp({ encryption, writeLog: () => {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/documents';
  async function request(method, path, status, data, user = owner) {
    const headers = user ? { Authorization: 'Bearer ' + user.token } : {};
    let body;
    if (typeof data === 'string') {
      body = new FormData();
      body.append('document', new Blob([data]), 'study.txt');
    } else if (data) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(data);
    }
    const res = await fetch(base + path, { method, headers, body });
    assert.equal(res.status, status, method + ' ' + path + ' got ' + res.status);
    return res.json();
  }
  try {
    await require('./localHistory')(base, tx, owner, other);
    await require('./localQuota')(tx, owner, other);
    await require('./localSessions')(base, tx, owner);
    if (process.argv.includes('--journey')) await require('./localJourney')(base);
    await request('GET', '', 401, null, null);
    const doc = await request('POST', '', 202, 'Practice SQL');
    const path = '/' + doc.id;
    assert.equal(doc.status, 'queued');
    assert.equal(doc.text, undefined);
    await require('./localFiles')(base, owner, other, tx, doc);
    await request('GET', path, 404, null, other);
    await request('DELETE', path, 404, null, other);
    const job = (fn = encode) => processOne(client, fn, undefined, doc.id);
    await job(async () => { throw new Error('offline'); });
    assert.equal((await request('GET', path, 200)).status, 'failed');
    await request('POST', path + '/retry', 202);
    await job();
    const ready = await request('GET', path, 200);
    assert.equal(ready.status, 'ready');
    assert.equal(ready._count.chunks, 1);
    if (process.argv.includes('--career')) await require('./localCareer')({ ai, owner, other, base });
    if (process.argv.includes('--agents')) {
      await require('./localAgents')({ ai, owner, other, base });
    }
    const query = { query: 'What to practice?', documentId: doc.id };
    assert.deepEqual(await request('POST', '/search', 200, query, other), []);
    ai.embed = async () => { throw new Error('not configured'); };
    await request('POST', '/search', 503, query);
    ai.embed = encode;
    const answer = await request('POST', '/ask', 200, query);
    assert.equal(answer.sources[0].quote, 'SQL');
    await request('PUT', path, 202, 'Study SQL again');
    assert.equal(await tx.documentChunk.count({ where: { documentId: doc.id } }), 0);
    await job(async () => {
      await request('PUT', path, 202, 'Latest SQL content');
      return encode();
    });
    assert.equal((await request('GET', path, 200)).status, 'queued');
    await job();
    assert.equal((await request('POST', '/search', 200, query))[0].content, 'Latest SQL content');
    const replaced = await tx.document.findUnique({ where: { id: doc.id } });
    const storage = require('../src/storage/files');
    const managed = require('../src/storage/managed');
    const pending = await tx.fileRemoval.count();
    await managed.cleanup();
    assert.ok(await tx.fileRemoval.count() < pending);
    assert.equal((await storage.read(replaced.fileMeta, null)).toString(), 'Latest SQL content');
    await request('DELETE', path, 200);
    await managed.cleanup();
    await assert.rejects(storage.read(replaced.fileMeta, null), { code: 'ENOENT' });
    assert.equal(await tx.documentChunk.count({ where: { documentId: doc.id } }), 0);
    assert.deepEqual(await request('GET', '', 200), []);
    await request('POST', '', 202, 'Same content', other);
    await request('POST', '', 409, 'Same content', other);
    console.log('RAG HTTP lifecycle passed, rolling back synthetic records');
  } finally {
    server.close();
  }
  throw rollback;
}

db.$transaction(run, { timeout: process.argv.includes('--browser') ? 60000 : 30000 }).catch(error => {
  if (error !== rollback) throw error;
}).finally(async () => { temp.remove(); await db.$disconnect(); });
