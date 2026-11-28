import { z } from 'zod';
import { id, instant, limit, page, path, remote, text, tool } from '../core.ts';

const recipient = z.string().regex(/^\+?[1-9]\d{5,14}$|^[\w.-]{1,100}@(s\.whatsapp\.net|g\.us|lid)$/);
const normalize = (value: string) => value.replace(/^\+/, '');

export const whatsapp = {
  whatsapp_search_contacts: tool('Find WhatsApp contacts with local chat records by name or number.', 'read',
    z.object({ query: text, limit, page }), (runtime, args) => runtime.whatsappRead('contacts', args)),
  whatsapp_list_chats: tool('List recent WhatsApp chats or search by name or JID.', 'read',
    z.object({ query: text.optional(), limit, page }), (runtime, args) => runtime.whatsappRead('chats', args)),
  whatsapp_list_messages: tool('Read recent WhatsApp messages or search by text, chat, or time range.', 'read',
    z.object({ chatId: id.optional(), query: text.optional(), after: instant.optional(), before: instant.optional(), limit, page })
      .refine(args => !args.after || !args.before || Date.parse(args.after) < Date.parse(args.before), 'after must be earlier than before'),
    (runtime, args) => runtime.whatsappRead('messages', args)),
  whatsapp_message_context: tool('Read messages around a specific WhatsApp message within its chat.', 'read',
    z.object({ chatId: id, messageId: id, before: z.number().int().min(0).max(25).default(5), after: z.number().int().min(0).max(25).default(5) }),
    (runtime, args) => runtime.whatsappRead('context', args)),
  whatsapp_send_text: remote('whatsapp', 'send_message', 'Send a text to one WhatsApp phone number or chat JID.', 'send',
    z.object({ recipient, message: z.string().min(1).max(65_536) }), args => ({ ...args, recipient: normalize(args.recipient) })),
  whatsapp_send_file: remote('whatsapp', 'send_file', 'Send a local file to one WhatsApp phone number or chat JID.', 'send',
    z.object({ recipient, file: path }), args => ({ recipient: normalize(args.recipient), media_path: args.file })),
  whatsapp_send_voice: remote('whatsapp', 'send_audio_message', 'Send an audio file as a WhatsApp voice message.', 'send',
    z.object({ recipient, file: path }), args => ({ recipient: normalize(args.recipient), media_path: args.file })),
  whatsapp_download_attachment: remote('whatsapp', 'download_media', 'Download a WhatsApp attachment to the local bridge and return its path.', 'write',
    z.object({ messageId: id, chatId: id }), args => ({ message_id: args.messageId, chat_jid: args.chatId })),
};
