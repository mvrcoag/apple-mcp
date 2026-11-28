import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { isAbsolute } from 'node:path';
import { calendar } from './apps/calendar.ts';
import { mail } from './apps/mail.ts';
import { messages } from './apps/messages.ts';
import { notes } from './apps/notes.ts';
import { reminders } from './apps/reminders.ts';
import { whatsapp } from './apps/whatsapp.ts';
import { command } from './core.ts';
import type { Effect, Runtime } from './core.ts';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { newUpstreams } from './upstream.ts';
import { downloadAttachment } from './native/whatsapp-media.ts';

const apps = { calendar, mail, messages, notes, reminders, whatsapp };

function register(server: McpServer, runtime: Runtime, name: string, entry: {
  description: string;
  effect: Effect;
  schema: z.ZodType;
  run: (runtime: Runtime, args: unknown) => Promise<unknown>;
}) {
  server.registerTool(name, {
    description: entry.description,
    inputSchema: entry.schema,
    outputSchema: z.object({ data: z.unknown() }),
    annotations: {
      readOnlyHint: entry.effect === 'read',
      destructiveHint: entry.effect === 'delete' || entry.effect === 'send' || /_update$/.test(name),
      idempotentHint: entry.effect === 'read',
      openWorldHint: entry.effect === 'send',
    },
  }, async (args, { signal }): Promise<CallToolResult> => {
    try {
      signal.throwIfAborted();
      const data = await entry.run({
        whatsappRead: runtime.whatsappRead,
        whatsappDownload: input => runtime.whatsappDownload(input, signal),
        command: (executable, argv, timeout) => runtime.command(executable, argv, timeout, signal),
        upstream: (app, name, input) => runtime.upstream(app, name, input, signal),
      }, args);
      return { structuredContent: { data: data ?? null }, content: [{ type: 'text', text: JSON.stringify(data ?? null) }] };
    } catch (error) {
      const local = error instanceof Error ? error.message : 'The local app operation failed.';
      const advice = entry.effect === 'read' ? '' : ' Check the app before retrying a write.';
      return { isError: true, content: [{ type: 'text', text: local + advice }] };
    }
  });
}

export function createServer(app: keyof typeof apps, runtime: Runtime) {
  const server = new McpServer({ name: 'apple-mcp-' + app, version: '0.1.0' });
  for (const [name, entry] of Object.entries(apps[app])) {
    register(server, runtime, name, entry);
  }
  return server;
}

const [app] = process.argv.slice(2);
if (import.meta.main) {
  if (!app || !Object.hasOwn(apps, app)) {
    process.stderr.write('Usage: node src/server.ts <' + Object.keys(apps).join('|') + '>\n');
    process.exitCode = 1;
  } else {
    const upstreams = newUpstreams();
    const server = createServer(app as keyof typeof apps, {
      command,
      upstream: upstreams.call,
      whatsappDownload: (args, signal) => downloadAttachment(process.env, args, signal),
      whatsappRead: async (operation, args) => {
        const database = process.env.APPLE_MCP_WHATSAPP_DB;
        if (!database || !isAbsolute(database)) throw new Error('Set APPLE_MCP_WHATSAPP_DB to the absolute path of the bridge messages.db.');
        const { whatsappStore } = await import('./native/whatsapp-store.ts');
        try { return whatsappStore(database, operation, args); }
        catch { throw new Error('Could not read the WhatsApp store or find the requested message. Check the database path and chat ID.'); }
      },
    });
    const transport = new StdioServerTransport();
    const shutdown = async () => {
      await Promise.allSettled([upstreams.close(), server.close()]);
    };
    process.stdin.once('end', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
    process.once('SIGINT', () => void shutdown());
    await server.connect(transport);
  }
}
