const { Client, InMemoryTransport } = require('@modelcontextprotocol/client');
const { createServer } = require('./server');
const { tools } = require('./registry');

const write = row => console.log(JSON.stringify(row));

// One authenticated operation owns both ends. No shared user identity or public listener.
async function withTools(userId, names, operation, options = {}) {
  const scope = require('../src/ai/quota').current();
  if (scope && scope.userId !== userId) throw new Error('Account mismatch');
  const { timeoutMs = 10000, log = write, registry = tools } = options;
  const server = createServer(userId, names, options);
  const client = new Client({ name: 'career-copilot-backend', version: '1.0.0' });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const { tools: discovered } = await client.listTools();
    const allowed = new Set(discovered.map(tool => tool.name));
    const declarations = discovered.map(({ name, description, inputSchema }) => ({
      name, description, parameters: { type: 'object', properties: inputSchema.properties || {},
        ...(inputSchema.required ? { required: inputSchema.required } : {}) },
    }));

    async function call(name, args = {}) {
      const start = performance.now();
      let outcome = 'rejected';
      try {
        if (!allowed.has(name)) return { error: 'Tool not allowed' };
        const input = registry[name].inputSchema.safeParse(args);
        if (!input.success) return { error: 'Invalid tool arguments' };
        outcome = 'failed';
        const result = await client.callTool({ name, arguments: input.data }, { timeout: timeoutMs + 500 });
        if (result.isError) {
          if (result.content[0]?.text === 'Tool timed out') outcome = 'timeout';
          return { error: 'Tool unavailable' };
        }
        const valid = registry[name].outputSchema.safeParse(result.structuredContent);
        if (!valid.success) return { error: 'Invalid tool result' };
        outcome = 'success';
        return valid.data;
      } catch {
        return { error: 'Tool unavailable' };
      } finally {
        log({ event: 'mcp.tool', tool: allowed.has(name) ? name : 'unknown', outcome,
          durationMs: Math.round(performance.now() - start) });
      }
    }
    return await operation({ declarations, call });
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

function readTools(userId, names) {
  return withTools(userId, names, ({ call }) => Promise.all(names.map(name => call(name))));
}

module.exports = { withTools, readTools };
