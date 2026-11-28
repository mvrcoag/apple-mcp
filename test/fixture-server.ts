import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from '../src/server.ts';

const app = process.argv[2] as Parameters<typeof createServer>[0];
const server = createServer(app, {
  whatsappRead: async (tool, args) => ({ upstream: 'whatsapp-store', tool, args }),
  whatsappDownload: async args => ({ upstream: 'whatsapp-bridge', tool: 'download-v2', args }),
  command: async (executable, args) => {
    if (args.includes('fixture-failure')) throw new Error('fixture failure');
    const id = executable === 'remindctl' && args[0] === 'info' ? args[3] : undefined;
    const returnedId = id?.startsWith('00000000') ? id.replace(/^0/, '1') : id;
    return { executable, args, id: returnedId };
  },
  upstream: async (upstream, tool, args) => ({ upstream, tool, args }),
});
await server.connect(new StdioServerTransport());
