const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.match(process.env.PERF_FIXTURE, /^perf-[0-9a-f]{12}$/);
assert.equal(url.search, '');
const db = require('../src/lib/prisma');
const { createApp } = require('../src/index');
const { sign } = require('../src/services/sessions');
const legacy = process.argv.includes('--legacy');
const log = data => console.log('PERF ' + JSON.stringify(data));

async function main() {
  assert.equal(await db.user.count(), 0, 'Requires fresh database');
  const owner = await db.user.create({ data: { name: 'Performance', email: randomUUID() + '@example.invalid', passwordHash: randomUUID() } });
  const userId = owner.id;
  const session = await db.authSession.create({ data: { userId, expiresAt: new Date(Date.now() + 600000) } });
  const headers = { Authorization: 'Bearer ' + sign(session, 'access') };
  await db.$executeRaw`INSERT INTO chat_messages(user_id, role, content)
    SELECT ${userId}, CASE WHEN i%2=0 THEN 'assistant' ELSE 'user' END, repeat('study ',40) || i
    FROM generate_series(1,2000) i`;
  const sample = { strengths: ['SQL'] };
  await db.resume.create({ data: { userId, rawText: 'a'.repeat(95000), analysisJson: sample } });
  await db.$executeRawUnsafe('ANALYZE chat_messages');
  const plan = await db.$queryRaw`EXPLAIN (ANALYZE, FORMAT JSON)
    SELECT * FROM chat_messages WHERE user_id = ${userId} ORDER BY created_at DESC,id DESC LIMIT 41`;
  const root = plan[0]['QUERY PLAN'][0].Plan;
  log({ scan: root.Plans[0]['Node Type'], rows: root['Actual Rows'] });
  const server = createApp({ writeLog() {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const chat = 'chat/history' + (legacy ? '' : '?recent=41');
  const paths = [chat, 'resume/analysis', 'career/analytics'];
  async function request(path) {
    const start = performance.now();
    const response = await fetch(base + path, { headers, signal: AbortSignal.timeout(10000) });
    const content = await response.text();
    const ms = performance.now() - start;
    assert.equal(response.status, 200, path + ' HTTP ' + response.status);
    const data = JSON.parse(content);
    if (path === chat) {
      assert.equal(data.length, legacy ? 2000 : 41);
      assert.ok(data.at(-1).content.endsWith(' 2000'));
    } else if (path === paths[1]) {
      assert.deepEqual(data.analysisJson, sample);
      assert.ok(!('rawText' in data));
    } else assert.equal(data.goals, 0);
    return { ms, bytes: Buffer.byteLength(content) };
  }
  const started = performance.now();
  try {
    for (let i = 0; i < 12; i++) await request(paths[i % 3]);
    for (const concurrency of [1, 6, 16]) {
      const results = paths.map(() => []);
      const start = performance.now();
      let i = 0;
      await Promise.all(Array.from({ length: concurrency }, async () => {
        while (i < 90) {
          const index = i++ % 3;
          results[index].push(await request(paths[index]));
        }
      }));
      log({ concurrency, requests: 90, rps: Math.round(90000 / (performance.now() - start)) });
      for (const [index, rows] of results.entries()) {
        rows.sort((a, b) => a.ms - b.ms);
        const pct = p => Number(rows[Math.ceil(rows.length * p) - 1].ms.toFixed(2));
        log({ path: paths[index], bytes: rows[0].bytes, p50: pct(.5), p95: pct(.95) });
      }
    }
    // 12 warmups and 270 timed reads use 282 of this process's 300 requests per minute.
    const burst = await Promise.all(Array.from({ length: 32 }, async () => {
      const response = await fetch(base + 'resume/analysis', { headers, signal: AbortSignal.timeout(10000) });
      await response.arrayBuffer();
      assert.ok([200, 429].includes(response.status));
      if (response.status === 429) assert.ok(Number(response.headers.get('Retry-After')) > 0);
      return response.status;
    }));
    const limited = burst.filter(status => status === 429).length;
    const sameWindow = performance.now() - started < 60000;
    if (sameWindow) assert.equal(limited, 14);
    log({ burst: burst.length, limited, sameWindow });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
main().catch(error => { console.error(error.name, error.code, error.message.slice(0,120)); process.exitCode = 1; })
  .finally(() => db.$disconnect());
