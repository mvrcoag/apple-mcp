import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { Agent, request as httpRequest } from 'node:http';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { z } from 'zod';

const response = z.object({ success: z.literal(true), path: z.string() });
const directAgent = new Agent();

function requestLoopback(url: string, options: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, {
      method: options.method,
      headers: options.headers as Record<string, string>,
      signal: options.signal ?? undefined,
      agent: directAgent,
    }, res => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 65_536) res.destroy(new Error('WhatsApp bridge response is too large.'));
        else chunks.push(chunk);
      });
      res.once('error', reject);
      res.once('end', () => {
        const code = res.statusCode ?? 0;
        const status = code >= 200 && code <= 599 ? code : 502;
        const body = status === 204 || status === 304 ? null : Buffer.concat(chunks).toString('utf8');
        resolve(new Response(body, { status }));
      });
    });
    req.once('error', reject);
    req.end(String(options.body ?? ''));
  });
}

export async function downloadAttachment(
  env: NodeJS.ProcessEnv,
  input: { chatId: string; messageId: string },
  signal?: AbortSignal,
  request: (url: string, options: RequestInit) => Promise<Response> = requestLoopback,
) {
  const database = env.APPLE_MCP_WHATSAPP_DB;
  if (!database || !isAbsolute(database)) throw new Error('Set APPLE_MCP_WHATSAPP_DB to the bridge messages.db.');
  const port = Number(env.APPLE_MCP_WHATSAPP_DOWNLOAD_PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('Invalid WhatsApp bridge port.');
  const { chatId, messageId } = input;
  if (chatId.includes('\0') || messageId.includes('\0')) throw new Error('Invalid attachment identifiers.');
  const store = await realpath(dirname(database)).catch(() => {
    throw new Error('Could not find the configured WhatsApp store.');
  });
  const cache = join(store, 'mcp-media-v2');
  const expectedName = createHash('sha256').update(chatId).update('\0').update(messageId).digest('hex');
  const timeout = AbortSignal.timeout(60_000);
  let reply: Response;
  try {
    reply = await request('http://127.0.0.1:' + port + '/api/download-v2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message_id: messageId, chat_jid: chatId }),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    throw new Error('Could not reach the patched local WhatsApp download endpoint.');
  }
  if (reply.status === 404) throw new Error('Apply the WhatsApp bridge download patch before using this tool.');
  if (!reply.ok) throw new Error('The WhatsApp bridge could not download or verify this attachment.');
  const parsed = response.safeParse(await reply.json().catch(() => null));
  if (!parsed.success || !isAbsolute(parsed.data.path)) throw new Error('The bridge returned an invalid attachment path.');
  const path = await realpath(parsed.data.path).catch(() => '');
  const info = await lstat(parsed.data.path).catch(() => null);
  const filename = basename(path);
  const extension = filename.slice(expectedName.length);
  if (!info?.isFile() || dirname(path) !== cache || !filename.startsWith(expectedName)
    || (extension && !/^\.[a-zA-Z0-9]{1,12}$/.test(extension))) {
    throw new Error('The downloaded file did not match the requested message.');
  }
  return { success: true, file_path: path };
}
