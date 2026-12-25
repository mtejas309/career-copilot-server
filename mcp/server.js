const { McpServer } = require('@modelcontextprotocol/server');
const { tools } = require('./registry');

const error = message => ({ isError: true, content: [{ type: 'text', text: message }] });

function createServer(userId, names, { registry = tools, timeoutMs = 10000 } = {}) {
  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) throw new Error('Authentication required');
  const server = new McpServer({ name: 'career-copilot', version: '1.0.0' });
  for (const name of names) {
    if (!Object.hasOwn(registry, name)) throw new Error('Unknown tool');
    const { description, inputSchema, outputSchema, run } = registry[name];
    server.registerTool(name, {
      description, inputSchema, outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async args => {
      let timer;
      try {
        const expired = new Promise(resolve => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        });
        // Only the verified session supplies the owner, never an MCP argument.
        const value = await Promise.race([run(userId, args), expired]);
        if (value === null) return error('Tool timed out');
        if (value?.error) return error('Tool data unavailable');
        const output = outputSchema.safeParse(value);
        if (!output.success) return error('Invalid tool result');
        return {
          content: [{ type: 'text', text: JSON.stringify(output.data) }],
          structuredContent: output.data,
        };
      } catch {
        return error('Tool unavailable');
      } finally {
        clearTimeout(timer);
      }
    });
  }
  return server;
}

module.exports = { createServer };
