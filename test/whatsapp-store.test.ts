import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { whatsappStore } from '../src/native/whatsapp-store.ts';

test('WhatsApp store filters and paginates, returns attachments, and scopes context to the chat', t => {
  const dir = mkdtempSync(join(tmpdir(), 'apple-mcp-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'messages.db');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE chats (jid TEXT PRIMARY KEY, name TEXT, last_message_time TEXT);
    CREATE TABLE messages (id TEXT, chat_jid TEXT, sender TEXT, content TEXT, timestamp TEXT,
      is_from_me INT, media_type TEXT, filename TEXT, file_length INT, PRIMARY KEY (id, chat_jid));
    INSERT INTO chats VALUES
      ('15551234567@s.whatsapp.net', 'Ángel', '2026-11-28T12:00:00Z'),
      ('example@g.us', 'Ángel group', '2026-11-28T16:00:00Z');
    INSERT INTO messages VALUES
      ('a', '15551234567@s.whatsapp.net', 'test', '10% el Miércoles', '2026-11-28T08:00:00-04:00', 0, NULL, NULL, NULL),
      ('b', '15551234567@s.whatsapp.net', 'test', 'File', '2026-11-28T12:00:00Z', 0, 'document', 'fixture.pdf', 20),
      ('c', '15551234567@s.whatsapp.net', 'test', 'Later', '2026-11-28T14:00:00Z', 1, NULL, NULL, NULL),
      ('b', 'example@g.us', 'group-test', 'Other chat', '2026-11-28T16:00:00Z', 0, NULL, NULL, NULL);
  `);
  db.close();
  const firstChat = '15551234567@s.whatsapp.net';
  const contacts = whatsappStore(path, 'contacts', { query: '+1555123', limit: 10, page: 0 });
  assert(Array.isArray(contacts));
  assert.deepEqual(contacts.map(row => row.id), [firstChat]);
  assert.deepEqual(whatsappStore(path, 'contacts', { query: 'ángel', limit: 10, page: 0 }), contacts);
  const chats = whatsappStore(path, 'chats', { limit: 1, page: 1 });
  assert(Array.isArray(chats));
  assert.deepEqual(chats.map(row => row.id), [firstChat]);

  const textMatches = whatsappStore(path, 'messages', { query: '%', limit: 5, page: 0 });
  assert(Array.isArray(textMatches));
  assert.deepEqual(textMatches.map(row => row.id), ['a']);
  const accented = whatsappStore(path, 'messages', { query: 'miércoles', limit: 5, page: 0 });
  assert.deepEqual(accented, textMatches);
  const inRange = whatsappStore(path, 'messages', {
    chatId: firstChat, after: '2026-11-28T07:00:00-04:00', before: '2026-11-28T12:30:00Z', limit: 5, page: 0,
  });
  assert(Array.isArray(inRange));
  assert.deepEqual(inRange.map(row => row.id), ['a', 'b']);

  const context = whatsappStore(path, 'context', { chatId: firstChat, messageId: 'b', before: 5, after: 5 });
  assert(!Array.isArray(context));
  assert.equal(context.message.fileName, 'fixture.pdf');
  assert.deepEqual(context.before.map(row => row.id), ['a']);
  assert.deepEqual(context.after.map(row => row.id), ['c']);
  assert.throws(() => whatsappStore(path, 'context', { chatId: 'missing@g.us', messageId: 'b', before: 5, after: 5 }));
});
