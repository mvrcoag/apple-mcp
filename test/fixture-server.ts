import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from '../src/server.ts';

const app = process.argv[2] as Parameters<typeof createServer>[0];
const server = createServer(app, {
  whatsappRead: async (tool, args) => ({ upstream: 'whatsapp-store', tool, args }),
  command: async (executable, args) => {
    if (args.includes('fixture-failure')) throw new Error('fixture failure');
    return { executable, args };
  },
  upstream: async (upstream, tool, args) => ({ upstream, tool, args }),
});
await server.connect(new StdioServerTransport());
