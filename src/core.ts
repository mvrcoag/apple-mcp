import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { WhatsAppReads } from './native/whatsapp-store.ts';

const execute = promisify(execFile);

export const text = z.string().min(1).max(4_000);
export const body = z.string().max(200_000);
export const id = text;
export const limit = z.number().int().min(1).max(100).default(20);
export const instant = z.iso.datetime({ offset: true });
export const page = z.number().int().min(0).max(10_000).default(0);
export const path = z.string().min(2).max(4096).startsWith('/');

export type Effect = 'read' | 'write' | 'send' | 'delete';

export interface Runtime {
  whatsappRead<K extends keyof WhatsAppReads>(operation: K, input: WhatsAppReads[K]): Promise<unknown>;
  whatsappDownload(input: { chatId: string; messageId: string }, signal?: AbortSignal): Promise<unknown>;
  command(executable: string, args: string[], timeout?: number, signal?: AbortSignal): Promise<unknown>;
  upstream(name: 'notes' | 'mail' | 'whatsapp', tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>;
}

export function tool<S extends z.ZodType>(
  description: string,
  effect: Effect,
  schema: S,
  run: (runtime: Runtime, args: z.output<S>) => Promise<unknown>,
) {
  return {
    description, effect, schema,
    run: (runtime: Runtime, validatedArgs: unknown) => run(runtime, validatedArgs as z.output<S>),
  };
}

export function remote<S extends z.ZodType<Record<string, unknown>>>(
  app: 'notes' | 'mail' | 'whatsapp', name: string, description: string, effect: Effect,
  schema: S, map?: (args: z.output<S>) => Record<string, unknown>,
) {
  return tool(description, effect, schema, (runtime, args) => runtime.upstream(app, name, map ? map(args) : args));
}

export function options(values: Record<string, string | number | boolean | undefined>) {
  return Object.entries(values).flatMap(([name, value]) => {
    if (value === undefined || value === false) return [];
    if (value === true) return ['--' + name];
    return ['--' + name, String(value)];
  });
}

export function decode(value: string): unknown {
  if (!value.trim()) return [];
  try {
    return JSON.parse(value);
  } catch {
    const lines = value.trim().split('\n');
    if (lines.length > 1) {
      try { return lines.map((line) => JSON.parse(line)); } catch { /* Plain CLI output. */ }
    }
    return value.trim();
  }
}

export async function command(executable: string, args: string[], timeout = 30_000, signal?: AbortSignal) {
  try {
    const { stdout } = await execute(executable, args, { signal, timeout, maxBuffer: 8 * 1024 * 1024 });
    const data = decode(stdout);
    if (typeof data === 'string') throw new Error('The local command did not return JSON.');
    return data;
  } catch (error) {
    const failure = error as { code?: string | number; killed?: boolean };
    if (failure.code === 'ENOENT') throw new Error('Required command is unavailable: ' + executable);
    if (failure.code === 'ABORT_ERR') throw new Error('The local command was cancelled.');
    if (failure.killed) throw new Error('The local command timed out.');
    throw new Error('The local command failed (' + String(failure.code ?? 'unknown') + '). Check macOS access and the app configuration.');
  }
}
