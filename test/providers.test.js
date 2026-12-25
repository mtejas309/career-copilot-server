const test = require('node:test');
const assert = require('node:assert/strict');
const { createRouter } = require('../src/lib/modelRouter');
const { parseResult } = require('../src/ai/structured');
const { randomUUID } = require('node:crypto');

const key = randomUUID();
const log = () => {};
const wait = async () => {};
const ok = (content = 'answer') => Response.json({
  choices: [{ message: { role: 'assistant', content } }],
  usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
});
const unavailable = status => new Response('private detail', { status });
const history = [{ role: 'user', content: 'test' }];
const declarations = [{ name: 'getUserProfile', description: 'Profile' }];
const call = (name = 'getUserProfile') => Response.json({ choices: [{ message: {
  role: 'assistant', tool_calls: [{ id: 'call-1', type: 'function',
    function: { name, arguments: '{}' } }],
} }] });

test('disabled configuration makes no network request, rejects invalid choices and requires explicit OpenAI opt-in', async () => {
  let calls = 0;
  const ai = createRouter({ OPENAI_API_KEY: key }, { request: async () => calls++, log });
  assert.equal(ai.status().chatEnabled, false);
  assert.deepEqual(await ai.checkAvailability(), []);
  await assert.rejects(ai.generateText('test'), { code: 'disabled' });
  await assert.rejects(ai.embed('test'), { code: 'embeddings_disabled' });
  assert.equal(calls, 0);
  for (const env of [{ AI_PROVIDERS: 'unknown' }, { AI_RETRIES: '10' }, { AI_TIMEOUT_MS: '0' },
    { AI_EMBEDDING_PROVIDER: 'ollama' }, { AI_EMBEDDING_PROVIDER: 'groq', AI_EMBEDDING_MODEL: 'test' }]) {
    assert.throws(() => createRouter(env));
  }
});

test('all five adapters select their own model and endpoint and expose only safe usage data', async () => {
  for (const [name, base] of Object.entries({
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
    openrouter: 'https://openrouter.ai/api/v1', groq: 'https://api.groq.com/openai/v1',
    openai: 'https://api.openai.com/v1', ollama: 'http://127.0.0.1:11434/v1',
  })) {
    const records = [];
    const env = { AI_PROVIDERS: name, [name.toUpperCase() + '_API_KEY']: key,
      [name.toUpperCase() + '_CHAT_MODEL']: 'test-model' };
    const ai = createRouter(env, { log: row => records.push(row), request: async (url, options) => {
      assert.equal(options.headers.Authorization, name === 'ollama' ? undefined : 'Bearer ' + key);
      if (options.method === 'GET') {
        assert.equal(url, base + '/models');
        return Response.json({ data: [{ id: 'test-model' }] });
      }
      assert.equal(url, base + '/chat/completions');
      assert.equal(JSON.parse(options.body).model, 'test-model');
      return ok();
    } });
    assert.equal((await ai.checkAvailability())[0].chatListed, true);
    assert.deepEqual(await ai.generateText('private prompt'), { text: 'answer', provider: name });
    assert.equal(records[1].totalTokens, 10);
    assert.ok(records[1].durationMs >= 0);
    const snapshot = JSON.stringify([ai.status(), records]);
    for (const datum of [key, 'private prompt', 'answer']) assert.equal(snapshot.includes(datum), false);
  }
});

test('retryable failures back off then switch provider, permanent failures stop', async () => {
  const env = { GEMINI_API_KEY: key, GROQ_API_KEY: key, AI_RETRIES: '2' };
  const pauses = [];
  let count = 0;
  const ai = createRouter(env, { log, wait: async ms => pauses.push(ms), request: async url => {
    count++;
    return url.includes('googleapis') ? unavailable(count === 1 ? 429 : 503) : ok();
  } });
  assert.equal((await ai.generateText('test')).provider, 'groq');
  assert.deepEqual(pauses, [250, 500]);
  assert.equal(count, 4);
  const denied = createRouter(env, { log, wait, request: async () => { count++; return unavailable(401); } });
  await assert.rejects(denied.generateText('test'), { code: 401 });
  assert.equal(count, 5);
});

test('timeout aborts a stalled request and prevents unbounded retries', async () => {
  const ai = createRouter({ GEMINI_API_KEY: key, AI_TIMEOUT_MS: '100', AI_RETRIES: '0' }, {
    log, wait, request: (_, { signal }) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(ok()), 2000);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); });
    }),
  });
  await assert.rejects(ai.generateText('test'), { code: 'exhausted' });
});

test('tool context is bounded, identity stays outside tool arguments and only known tools execute', async () => {
  const messages = [...Array.from({ length: 30 }, () => ({ role: 'user', content: 'x'.repeat(5000) })), ...history];
  const seen = [];
  const ai = createRouter({ GROQ_API_KEY: key, AI_CONTEXT_CHARS: '10000' }, { log, request: async (_, options) => {
    seen.push(JSON.parse(options.body));
    return seen.length === 1 ? call() : ok();
  } });
  const result = await ai.generateWithTools(messages, 'system', declarations, async (name, args) => {
    assert.equal(name, 'getUserProfile');
    assert.deepEqual(args, {});
    return { skills: ['React'] };
  }, 7);
  assert.equal(result.text, 'answer');
  assert.equal(seen[0].messages.length, 3);
  assert.equal(seen[1].messages.at(-1).role, 'tool');
  const blocked = createRouter({ GROQ_API_KEY: key }, { log, request: async () => call('unknown') });
  await assert.rejects(blocked.generateWithTools(history, 'system', declarations, assert.fail, 7), { code: 'invalid_tool' });
  const loop = createRouter({ GROQ_API_KEY: key }, { log, request: async () => call() });
  let calls = 0;
  await assert.rejects(loop.generateWithTools(history, 'system', declarations, async () => ++calls, 7), { code: 'tool_limit' });
  assert.equal(calls, 4);
});

test('embeddings use a pinned model independent of chat, reject invalid vectors', async () => {
  const env = { AI_EMBEDDING_PROVIDER: 'ollama', AI_EMBEDDING_MODEL: 'local-embed', GROQ_API_KEY: key };
  let vector = [0.3, -0.4];
  const ai = createRouter(env, { log, request: async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:11434/v1/embeddings');
    assert.deepEqual(JSON.parse(options.body), { input: 'hello', model: 'local-embed' });
    return Response.json({ data: [{ embedding: vector }] });
  } });
  assert.deepEqual(await ai.embed('hello'), { vector, model: 'local-embed', provider: 'ollama' });
  vector = ['bad'];
  await assert.rejects(ai.embed('hello'), { code: 'invalid_embedding' });
});

test('all eight structured tasks reject partial results and validate nested roadmap data', () => {
  for (const task of ['resume','roadmap','career','daily','readiness','interview','evaluation','summary']) {
    assert.throws(() => parseResult(task, '{}'), { code: 'invalid_output' });
    assert.throws(() => parseResult(task, 'not json'), { code: 'invalid_output' });
  }
  const plan = { title: 'Study', goal: 'HTTP', duration: 1,
    weeks: [{ weekNumber: 1, theme: 'Web', resources: [], goals: ['Build an API'] }] };
  assert.deepEqual(parseResult('roadmap', '```json\n' + JSON.stringify(plan) + '\n```'), plan);
  plan.weeks[0].goals = [42];
  assert.throws(() => parseResult('roadmap', JSON.stringify(plan)), { code: 'invalid_output' });
});

test('a temporary outage after a tool read never forwards its results to a second provider', async () => {
  const hosts = [];
  const api = createRouter({ GROQ_API_KEY: key, GEMINI_API_KEY: key, AI_RETRIES: '0' }, {
    log, request: async url => {
      hosts.push(new URL(url).hostname);
      return hosts.length === 1 ? call() : unavailable(503);
    },
  });
  await assert.rejects(api.generateWithTools(history, 'system', declarations, async () => ({}), 7), { code: 503 });
  assert.equal(hosts.length, 2);
  assert.equal(new Set(hosts).size, 1);
});

test('model discovery reports failed connections and embeddings never switch model', async () => {
  const env = { AI_EMBEDDING_PROVIDER: 'gemini', AI_EMBEDDING_MODEL: 'embed',
    GEMINI_API_KEY: key, GROQ_API_KEY: key, AI_RETRIES: '0' };
  const hosts = [];
  const ai = createRouter(env, { log, request: async url => {
    hosts.push(new URL(url).hostname);
    throw new TypeError('offline');
  } });
  const reports = await ai.checkAvailability();
  assert.ok(reports.every(r => !r.reachable));
  hosts.length = 0;
  await assert.rejects(ai.embed('hello'), { code: 'network' });
  assert.deepEqual(hosts, ['generativelanguage.googleapis.com']);
});

test('Workers AI sends only embeddings to the account endpoint and validates pinned BGE dimensions', async () => {
  const account = 'a'.repeat(32);
  const model = '@cf/baai/bge-small-en-v1.5';
  const env = { AI_PROVIDERS: 'groq', GROQ_API_KEY: 'test-chat', AI_EMBEDDING_PROVIDER: 'cloudflare',
    AI_EMBEDDING_MODEL: model, CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: key };
  const logs = [];
  let vector = Array(384).fill(0.1);
  const ai = createRouter(env, { log: record => logs.push(record), request: async (url, options) => {
    if (url.includes('api.groq.com')) {
      assert.equal(options.headers.Authorization, 'Bearer test-chat');
      return ok();
    }
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/v1/embeddings');
    assert.equal(options.headers.Authorization, 'Bearer ' + key);
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), { model, input: 'fixture text' });
    return Response.json({ data: [{ embedding: vector }] });
  } });
  assert.equal((await ai.generateText('fixture text')).provider, 'groq');
  assert.deepEqual(await ai.embed('fixture text'), { provider: 'cloudflare', model, vector });
  for (vector of [[1], Array(384).fill(0), Array(384).fill(null)]) {
    await assert.rejects(ai.embed('fixture text'), { code: 'invalid_embedding' });
  }
  const visible = JSON.stringify([ai.status(), logs]);
  for (const secret of [key, account, 'fixture text']) assert.ok(!visible.includes(secret));
  for (const invalid of [{ CLOUDFLARE_ACCOUNT_ID: '../invalid' }, { CLOUDFLARE_API_TOKEN: '' },
    { AI_PROVIDERS: 'cloudflare' }, { AI_EMBEDDING_MODEL: 'other' }]) {
    assert.throws(() => createRouter({ ...env, ...invalid }));
  }
});

test('Groq OSS chat uses a larger structured response budget and bounded reasoning', async () => {
  let sent;
  const ai = createRouter({ AI_PROVIDERS: 'groq', GROQ_API_KEY: key, GROQ_CHAT_MODEL: 'openai/gpt-oss-20b' },
    { log, request: async (_, options) => { sent = JSON.parse(options.body); return ok(); } });
  await ai.generateText('fixture');
  assert.equal(sent.reasoning_effort, 'low');
  assert.equal(sent.max_completion_tokens, 4096);
});
