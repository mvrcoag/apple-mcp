import { DatabaseSync } from 'node:sqlite';

type Scope = { limit: number; page: number };
export type WhatsAppReads = {
  chats: Scope & { query?: string };
  contacts: Scope & { query: string };
  messages: Scope & { chatId?: string; query?: string; after?: string; before?: string };
  context: { chatId: string; messageId: string; before: number; after: number };
};

const selectMessage = `
  SELECT id, chat_jid AS chatId, sender, content AS text, timestamp,
         is_from_me AS fromMe, media_type AS mediaType, filename AS fileName, file_length AS fileLength
  FROM messages
`;

function noPlus(query: string) {
  return /^\+\d+$/.test(query) ? query.slice(1) : query;
}

export function whatsappStore(filename: string, operation: keyof WhatsAppReads, input: WhatsAppReads[keyof WhatsAppReads]) {
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    database.function('fold', { deterministic: true },
      value => typeof value === 'string' ? value.normalize('NFC').toLowerCase() : '');
    if (operation === 'chats' || operation === 'contacts') {
      const args = input as WhatsAppReads['chats'];
      const search = noPlus(args.query ?? '');
      const kind = operation === 'contacts' ? "AND (jid LIKE '%@s.whatsapp.net' OR jid LIKE '%@lid')" : '';
      const order = operation === 'contacts' ? 'name COLLATE NOCASE, jid' : 'julianday(last_message_time) DESC, jid';
      return database.prepare(`
        SELECT jid AS id, name, last_message_time AS lastMessageAt FROM chats
        WHERE (instr(fold(name), fold(?)) > 0 OR instr(fold(jid), fold(?)) > 0)
        ${kind} ORDER BY ${order} LIMIT ? OFFSET ?
      `).all(search, search, args.limit, args.page * args.limit);
    }

    if (operation === 'messages') {
      const args = input as WhatsAppReads['messages'];
      return database.prepare(`
        ${selectMessage}
        WHERE (? IS NULL OR chat_jid = ?)
          AND (? IS NULL OR instr(fold(content), fold(?)) > 0)
          AND (? IS NULL OR julianday(timestamp) > julianday(?))
          AND (? IS NULL OR julianday(timestamp) < julianday(?))
        ORDER BY julianday(timestamp) DESC, chat_jid, id LIMIT ? OFFSET ?
      `).all(args.chatId ?? null, args.chatId ?? null, args.query ?? null, args.query ?? null,
        args.after ?? null, args.after ?? null, args.before ?? null, args.before ?? null, args.limit, args.page * args.limit);
    }

    const args = input as WhatsAppReads['context'];
    const target = database.prepare(selectMessage + ' WHERE chat_jid = ? AND id = ?').get(args.chatId, args.messageId);
    if (!target || typeof target.timestamp !== 'string') throw new Error('Message not found in the specified chat.');
    const before = database.prepare(`
      ${selectMessage}
      WHERE chat_jid = ? AND (julianday(timestamp), id) < (julianday(?), ?)
      ORDER BY julianday(timestamp) DESC, id DESC LIMIT ?
    `).all(args.chatId, target.timestamp, args.messageId, args.before).reverse();
    const after = database.prepare(`
      ${selectMessage}
      WHERE chat_jid = ? AND (julianday(timestamp), id) > (julianday(?), ?)
      ORDER BY julianday(timestamp), id LIMIT ?
    `).all(args.chatId, target.timestamp, args.messageId, args.after);
    return { before, message: target, after };
  } finally {
    database.close();
  }
}
