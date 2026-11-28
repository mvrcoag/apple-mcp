import { writeFileSync, writeSync } from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

if (process.argv[2] === '--noisy') writeSync(2, Buffer.alloc(512 * 1024, 'x'));
const server = new Server({ name: 'fixture-upstream', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(CallToolRequestSchema, async (request, { signal }) => {
  const data = { name: request.params.name, args: request.params.arguments };
  const reject = request.params.arguments?.recipient === '15550000000';
  const probe = process.argv[2];
  if (probe && request.params.arguments?.message === 'hold for cancellation') {
    await new Promise<void>(resolve => {
      signal.addEventListener('abort', () => {
        writeFileSync(probe, 'cancelled');
        resolve();
      }, { once: true });
      writeFileSync(probe, 'ready');
    });
  }
  return {
    structuredContent: { result: reject ? { success: false } : data },
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
});
await server.connect(new StdioServerTransport());
