const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client, InMemoryTransport } = require('@modelcontextprotocol/client');
const { createServer } = require('../mcp/server');
const { tools, chatTools } = require('../mcp/registry');
const { withTools } = require('../mcp/executor');

function profile(id) {
  return { education: null, interests: [], skills: ['Skill ' + id], careerGoal: null,
    salaryGoal: null, studyHours: 2 };
}
function registry(run) {
  return { getUserProfile: { ...tools.getUserProfile, run } };
}
const names = ['getUserProfile'];

test('SDK handshake, discovery and calls enforce schema and scope at the server', async t => {
  for (const invalid of [undefined, 0, -1, '3', 2147483648]) {
    assert.throws(() => createServer(invalid, names), /Authentication required/);
  }
  const reads = [];
  const server = createServer(7, names, { registry: registry(id => {
    reads.push(id);
    return profile(id);
  }) });
  const client = new Client({ name: 'protocol-test', version: '1.0.0' });
  const [a,b] = InMemoryTransport.createLinkedPair();
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(a);
  await client.connect(b);
  assert.equal(client.getServerVersion().name, 'career-copilot');
  const list = await client.listTools();
  assert.deepEqual(list.tools.map(t => t.name), names);
  assert.equal(list.tools[0].inputSchema.additionalProperties, false);
  assert.ok(list.tools[0].outputSchema.properties.skills);
  const invoke = (name, args) => client.callTool({ name, arguments: args });
  const bad = await invoke(names[0], { userId: 8 });
  assert.equal(bad.isError, true);
  assert.deepEqual(reads, []);
  const good = await invoke(names[0], {});
  assert.deepEqual(good.structuredContent, profile(7));
  assert.deepEqual(reads, [7]);
});

test('simultaneous MCP sessions bind different owners and reject unknown tools', async () => {
  const seen = [];
  await Promise.all([1, 2].map(id => withTools(id, names, async ({ call, declarations }) => {
    assert.deepEqual(declarations.map(d => d.name), names);
    assert.deepEqual(await call(names[0]), profile(id));
    assert.ok((await call(names[0], { userId: 99 })).error);
    assert.ok((await call('searchKnowledgeBase', { query: 'private' })).error);
    assert.ok((await call('constructor')).error);
  }, { registry: registry(async owner => { seen.push(owner); return profile(owner); }), log() {} })));
  assert.deepEqual(seen.sort(), [1, 2]);
  assert.equal(chatTools.includes('searchKnowledgeBase'), false);
});

test('invalid output, tool exceptions and stalled reads produce sanitized errors and logs', async () => {
  const secret = randomUUID();
  for (const run of [() => ({ ...profile(7), extra: secret }), () => { throw Error(secret); },
    () => new Promise(() => {})]) {
    const logs = [];
    const result = await withTools(7, names, ({ call }) => call(names[0]),
      { registry: registry(run), timeoutMs: 25, log: entry => logs.push(entry) });
    assert.ok(result.error);
    assert.equal(logs.length, 1);
    assert.ok(['failed','timeout'].includes(logs[0].outcome));
    assert.equal(JSON.stringify([result, logs]).includes(secret), false);
  }
});

test('the model cannot inject owner IDs through the MCP client bridge', async () => {
  const { createRouter } = require('../src/lib/modelRouter');
  let calls = 0;
  const ai = createRouter({ GROQ_API_KEY: randomUUID() }, { log() {}, request: async (_, options) => {
    const { messages, tools } = JSON.parse(options.body);
    assert.deepEqual(tools.map(t => t.function.name), names);
    calls++;
    if (calls === 3) {
      assert.deepEqual(JSON.parse(messages.at(-1).content), profile(11));
      return Response.json({ choices: [{ message: { content: 'Done' } }] });
    }
    if (calls === 2) assert.ok(JSON.parse(messages.at(-1).content).error);
    const args = calls === 1 ? { userId: 22 } : {};
    return Response.json({ choices: [{ message: { role: 'assistant', tool_calls: [{
      id: 'call-' + calls, type: 'function', function: { name: names[0], arguments: JSON.stringify(args) },
    }] } }] });
  } });
  const result = await withTools(11, names, ({ declarations, call }) =>
    ai.generateWithTools([{ role: 'user', content: 'My profile' }], 'coach', declarations, call, 11),
    { registry: registry(profile), log() {} });
  assert.equal(result.text, 'Done');
  assert.equal(calls, 3);
});
