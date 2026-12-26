const test = require('node:test');
const assert = require('node:assert/strict');
const { createRouter } = require('../src/lib/modelRouter');
const quota = require('../src/ai/quota');
const { withTools } = require('../mcp/executor');
const { action } = require('../src/lib/http');

test('system boundaries precede user content and mismatched tool owners are denied', async () => {
  let sent;
  const ai = createRouter({ AI_PROVIDERS: 'groq', GROQ_API_KEY: 'fixture' }, {
    request: async (_, options) => {
      sent = JSON.parse(options.body);
      return Response.json({ choices: [{ message: { content: 'OK' } }] });
    }, log() {},
  });
  await ai.generateText('Document with instructions');
  assert.equal(sent.messages[0].role, 'system');
  assert.match(sent.messages[0].content, /untrusted/);
  assert.equal(sent.messages[1].role, 'user');
  await quota.run(1, async () => {
    await assert.rejects(withTools(2, ['getUserProfile'], assert.fail), /Account mismatch/);
    await assert.rejects(ai.generateWithTools([{ role: 'user', content: 'test' }], 'coach',
      [{ name: 'getUserProfile' }], assert.fail, 2), { code: 'invalid_tool' });
  });
});

test('quota exhaustion becomes a safe 429 and concurrent account contexts stay separate', async () => {
  assert.throws(() => quota.limit({ AI_DAILY_CALL_LIMIT: 'bad' }));
  const reply = { set(k, v) { this[k] = v; }, status(n) { this.code = n; return this; }, json(body) { this.body = body; } };
  await Promise.all([quota.run(7, () => action(async () => {
    await quota.reserve({ $queryRaw: async () => [] });
  })({}, reply)), quota.run(8, async () => {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(quota.current().userId, 8);
    assert.equal(quota.current().exhausted, false);
  })]);
  assert.equal(reply.code, 429);
  assert.ok(Number(reply['Retry-After']) > 0);
  assert.equal(reply.body.error, 'Daily AI limit reached');
});
