import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { decode } from './core.ts';

const launch = z.strictObject({
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  cwd: z.string().optional(),
});

type App = 'notes' | 'mail' | 'whatsapp';
const defaults = {
  notes: { command: 'npx', args: ['--yes', 'apple-notes-mcp@2.15.1'] },
  mail: { command: 'npx', args: ['--yes', 'apple-mail-mcp@2.20.65'] },
};

const mailConfig = fileURLToPath(new URL('./native/mail-config.json', import.meta.url));
const mailMode = z.enum(['full', 'no_send', 'read_only']);
const modeKey = 'APPLE_MAIL_MCP_MODE';

export async function mailEnvironment(env: NodeJS.ProcessEnv) {
  let configuredMode = env[modeKey];
  if (!configuredMode) {
    const path = env.APPLE_MAIL_MCP_CONFIG_FILE?.trim()
      || join(homedir(), 'Library', 'Application Support', 'apple-mail-mcp', 'config.json');
    try {
      const source = await readFile(path, 'utf8');
      const candidate: unknown = JSON.parse(source)?.[modeKey];
      if (typeof candidate === 'string' && candidate) configuredMode = candidate;
      else if (source.includes(modeKey)) throw new Error('Mail policy was not applied.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Could not read the local Mail access mode.');
    }
  }
  const mode = mailMode.safeParse(configuredMode?.trim().toLowerCase() || 'full');
  if (!mode.success) throw new Error('Invalid APPLE_MAIL_MCP_MODE.');
  return { APPLE_MAIL_MCP_CONFIG_FILE: mailConfig, APPLE_MAIL_MCP_MODE: mode.data };
}

function configuration(app: App) {
  const setting = 'APPLE_MCP_' + app.toUpperCase() + '_COMMAND';
  const override = process.env[setting];
  if (override) {
    try { return launch.parse(JSON.parse(override)); }
    catch { throw new Error('Invalid ' + setting + ' launch configuration.'); }
  }
  if (app === 'whatsapp') throw new Error('Set ' + setting + ' to the local WhatsApp MCP launch command.');
  return defaults[app];
}

export function newUpstreams() {
  const active = new Map<App, Promise<Client>>();

  async function connect(app: App) {
    const client = new Client({ name: 'apple-mcp-suite', version: '0.1.0' });
    const env = {
      ...getDefaultEnvironment(), ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(app === 'mail' ? await mailEnvironment(process.env) : {}),
    };
    const transport = new StdioClientTransport({ ...configuration(app), env, stderr: 'ignore' });
    client.onclose = () => active.delete(app);
    try {
      await client.connect(transport, { timeout: 20_000 });
      return client;
    } catch {
      await client.close().catch(() => {});
      throw new Error('Could not start the local ' + app + ' MCP. Check its command and permissions.');
    }
  }

  async function call(app: App, name: string, args: Record<string, unknown>, signal?: AbortSignal) {
    let session = active.get(app);
    if (!session) {
      session = connect(app);
      active.set(app, session);
      const failed = session;
      void failed.catch(() => { if (active.get(app) === failed) active.delete(app); });
    }
    const client = await session;
    signal?.throwIfAborted();
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000, signal });
    const content = ('content' in result && Array.isArray(result.content)) ? result.content : [];
    const texts = content.flatMap(entry => (entry.type === 'text' ? [decode(entry.text)] : []));
    let data: unknown = result.structuredContent ?? (texts.length === 1 ? texts[0] : texts);
    if (data !== null && typeof data === 'object' && Object.keys(data).length === 1 && 'result' in data) {
      data = data.result;
    }
    if (result.isError || (data !== null && typeof data === 'object' && 'success' in data && data.success === false)) {
      throw new Error('The local ' + app + ' tool reported a failure.');
    }
    return data;
  }

  async function close() {
    await Promise.allSettled([...active.values()].map(async session => (await session).close()));
  }

  return { call, close };
}
