import { z } from 'zod';
import { instant, limit, options, path, text, tool } from '../core.ts';
import type { Runtime } from '../core.ts';

const chatId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const recipient = z.union([z.email(), z.string().regex(/^\+[1-9]\d{5,14}$/)]);
const cliValue = (value: string) => !value.startsWith('-');
const leadingHyphen = 'This imsg version cannot pass values that start with a hyphen';
const message = z.string().min(1).max(16_000).refine(cliValue, leadingHyphen);
function run(runtime: Runtime, verb: string, args: string[]) {
  return runtime.command('imsg', [verb, '--json', ...args]);
}

async function rows(runtime: Runtime, verb: string, args: string[]) {
  const data = await run(runtime, verb, args);
  return Array.isArray(data) ? data : [data];
}

export const messages = {
  messages_list_chats: tool('List recent Messages conversations and chat IDs.', 'read', z.object({ limit }),
    (runtime, args) => rows(runtime, 'chats', options(args))),
  messages_history: tool('Read Messages conversation history, optionally by date and with attachment metadata.', 'read',
    z.object({ chatId, limit, start: instant.optional(), end: instant.optional(), attachments: z.boolean().default(false) })
      .refine(args => !args.start || !args.end || Date.parse(args.start) < Date.parse(args.end), 'start must be earlier than end'),
    (runtime, { chatId, ...args }) => rows(runtime, 'history', options({ ...args, 'chat-id': chatId }))),
  messages_search: tool('Search text in local Messages history.', 'read', z.object({ query: text.refine(cliValue, leadingHyphen), limit }),
    (runtime, args) => rows(runtime, 'search', options(args))),
  messages_send: tool('Send text or a file to an existing chat, phone number, or iMessage email address.', 'send',
    z.object({
      chatId: chatId.optional(), to: recipient.optional(), text: message.optional(), file: path.optional(),
      service: z.enum(['auto', 'imessage', 'sms']).default('auto'),
    }).refine(args => Boolean(args.chatId) !== Boolean(args.to), 'Specify exactly one of chatId or to')
      .refine(args => Boolean(args.text || args.file), 'Specify text or a file'),
    (runtime, { chatId, ...args }) => run(runtime, 'send', options({ ...args, 'chat-id': chatId }))),
};
