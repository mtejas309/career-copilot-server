const { setTimeout: sleep } = require('node:timers/promises');

const definitions = {
  gemini: ['https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.1-flash-lite'],
  openrouter: ['https://openrouter.ai/api/v1', 'meta-llama/llama-3.3-70b-instruct:free'],
  groq: ['https://api.groq.com/openai/v1', 'llama-3.3-70b-versatile'],
  openai: ['https://api.openai.com/v1', 'gpt-4o-mini'],
  ollama: ['http://127.0.0.1:11434/v1', ''],
};

function config(env) {
  const order = (env.AI_PROVIDERS ?? 'gemini,openrouter,groq,ollama').split(',').map(s => s.trim()).filter(Boolean);
  const embedding = env.AI_EMBEDDING_PROVIDER?.trim();
  const embeddingModel = env.AI_EMBEDDING_MODEL?.trim();
  const cloudflare = embedding === 'cloudflare';
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (cloudflare && (!/^[0-9a-f]{32}$/i.test(account || '') || !env.CLOUDFLARE_API_TOKEN?.trim() ||
      embeddingModel !== '@cf/baai/bge-small-en-v1.5')) {
    throw new Error('Invalid Cloudflare embedding configuration');
  }
  if (order.some(name => !Object.hasOwn(definitions, name)) || new Set(order).size !== order.length ||
      !!embedding !== !!embeddingModel || (embedding && !cloudflare && (!Object.hasOwn(definitions, embedding) || embedding === 'groq'))) {
    throw new Error('Invalid AI provider configuration');
  }
  function limit(key, fallback, min, max) {
    const value = Number(env[key] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error('Invalid ' + key);
    return value;
  }
  const providers = Object.entries(definitions).map(([name, [url, fallback]]) => {
    const prefix = name.toUpperCase();
    const key = name === 'ollama' ? undefined : env[prefix + '_API_KEY']?.trim();
    const model = env[prefix + '_CHAT_MODEL']?.trim() || fallback;
    const enabled = name === 'ollama' || Boolean(key);
    return { name, url, key, model, chat: enabled && !!model && order.includes(name),
      embeddings: enabled && name === embedding };
  });
  if (cloudflare) providers.push({
    name: 'cloudflare', chat: false, embeddings: true, dimensions: 384,
    url: 'https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/v1',
    key: env.CLOUDFLARE_API_TOKEN.trim(),
  });
  return {
    providers, chat: order.map(name => providers.find(p => p.name === name)).filter(p => p.chat),
    embedding: providers.find(p => p.embeddings), embeddingModel,
    timeout: limit('AI_TIMEOUT_MS', 15000, 100, 120000),
    retries: limit('AI_RETRIES', 1, 0, 3),
    context: limit('AI_CONTEXT_CHARS', 32000, 10000, 100000),
  };
}

class ProviderError extends Error {
  constructor(code, retryable = false) {
    super('AI request failed');
    this.code = code;
    this.retryable = retryable;
  }
}

// Each configured provider exposes the same chat-completions wire protocol.
function adapter(provider, settings, { request = fetch, log = data => console.log(JSON.stringify(data)), wait = sleep }) {
  const headers = { 'Content-Type': 'application/json' };
  if (provider.key) headers.Authorization = 'Bearer ' + provider.key;

  async function send(path, body, attempt, deadline) {
    const started = performance.now();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ProviderError('deadline');
    if (body) await require('./quota').reserve();
    const signal = AbortSignal.timeout(Math.min(remaining, settings.timeout));
    let usage, outcome = 'invalid_response';
    try {
      const response = await request(provider.url + path, {
        method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body), signal, redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ProviderError(response.status, [408, 429, 500, 502, 503, 504].includes(response.status));
      }
      const data = await response.json();
      usage = data.usage;
      outcome = 'ok';
      return data;
    } catch (err) {
      const failure = err instanceof ProviderError ? err : signal.aborted ?
        new ProviderError('timeout', true) : err instanceof TypeError ?
          new ProviderError('network', true) : new ProviderError('invalid_response');
      outcome = failure.code;
      throw failure;
    } finally {
      const tokens = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
      log({ event: 'ai.request', provider: provider.name, operation: path, attempt, outcome,
        durationMs: Math.round(performance.now() - started), promptTokens: tokens(usage?.prompt_tokens),
        completionTokens: tokens(usage?.completion_tokens), totalTokens: tokens(usage?.total_tokens) });
    }
  }

  async function post(path, body, deadline) {
    for (let attempt = 0; ; attempt++) {
      try { return await send(path, body, attempt + 1, deadline); }
      catch (err) {
        if (!err.retryable || attempt >= settings.retries) throw err;
        await wait(250 * 2 ** attempt);
      }
    }
  }
  const options = provider.name === 'groq' && provider.model === 'openai/gpt-oss-20b'
    ? { reasoning_effort: 'low', max_completion_tokens: 4096 } : {};
  return {
    chat: (messages, tools, deadline) => post('/chat/completions', { model: provider.model, messages, tools, ...options }, deadline),
    embed: input => post('/embeddings', { model: settings.embeddingModel, input }, Date.now() + 70000),
    models: () => send('/models', undefined, 1, Date.now() + 5000),
  };
}

module.exports = { config, adapter, ProviderError };
