const test = require('node:test');
const assert = require('node:assert/strict');
process.env.AI_PROVIDERS = 'groq';
process.env.GROQ_API_KEY = require('node:crypto').randomUUID();
const routerModule = require('../src/lib/modelRouter');
// The module captures its transport when the router is constructed.
Object.assign(routerModule, routerModule.createRouter(process.env, {
  request: (...args) => globalThis.fetch(...args),
}));
const { chatReply } = require('../src/lib/ai');
const { ask } = require('../src/rag/search');

test('greetings avoid inference, definitions omit tools, personal requests retain them', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ choices: [{ message: { content: 'Example' } }] });
  });
  const run = content => chatReply(1, [{ role: 'user', content }]);
  assert.equal((await run('Hello!')).provider, 'local');
  assert.equal(sent.length, 0);
  await run('What is SQL?');
  await run('What is my roadmap?');
  assert.equal(sent.length, 2);
  assert.ok(!sent[0].tools?.length);
  assert.equal(sent[0].messages.at(-1).content, 'What is SQL?');
  assert.ok(sent[1].tools.length);
});

test('normal turns load four messages, recall can load nineteen', async t => {
  const repo = require('../src/repositories/chat');
  const sizes = [];
  t.mock.method(repo, 'recent', async (_, n) => { sizes.push(n); return []; });
  t.mock.method(repo, 'saveTurn', async () => ({}));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content: 'Example' } }] }));
  const service = require('../src/services/chat');
  await service.send(1, 'Explain SQL');
  await service.send(1, 'Recap our earlier discussion');
  assert.deepEqual(sizes, [4, 19]);
});

test('duplicate evidence is omitted without shifting the source of a later quote', async () => {
  const db = { $queryRaw: async () => ['one','one','two'].map((content, position) => ({ content, position, documentId: 5 })) };
  let passages;
  const router = { embed: async () => ({ vector: [1,0] }), generateGrounded: async (_, input) => {
    passages = JSON.parse(input).evidence;
    return { text: JSON.stringify({ answer: 'two', citations: [{ id: 2, quote: 'two' }] }) };
  } };
  const result = await ask(1, { query: 'second?' }, router, db);
  assert.deepEqual(passages.map(p => p.text), ['one','two']);
  assert.equal(result.sources[0].position, 2);
});
