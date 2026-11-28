import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

type Row = Record<string, unknown>;
const apps = ['calendar', 'mail', 'messages', 'notes', 'reminders', 'whatsapp'];
const args = process.argv.slice(2);
const selected = args.filter(arg => arg !== '--write-test');
if (selected.some(app => !apps.includes(app))) throw new Error('Unknown app');
const writes = args.includes('--write-test');
const marker = 'Apple MCP disposable test ' + randomUUID();
const row = (value: unknown) => value as Row;
const rows = (value: unknown) => {
  assert(Array.isArray(value), 'Expected a collection');
  return value.map(row);
};

async function step(client: Client, label: string, name: string, input: Row = {}) {
  const result = await client.callTool({ name, arguments: input }, undefined, { timeout: 105_000 });
  if (result.isError) {
    const message = 'content' in result && Array.isArray(result.content)
      ? result.content.map(item => item.type === 'text' ? item.text : '').join(' ')
      : '';
    throw new Error(label + ': ' + message);
  }
  const structured = result.structuredContent as { data?: unknown } | undefined;
  assert(structured && 'data' in structured, label + ': missing structured result');
  return structured.data;
}

async function using(app: string, callback: (client: Client) => Promise<void>) {
  const client = new Client({ name: 'apple-mcp-live-verification', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['src/server.ts', app], stderr: 'pipe',
      // The launch configurations are local-only. This runner logs test steps and never prints configured paths.
      env: Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
        entry[1] !== undefined && (entry[0] === 'PATH' || entry[0].startsWith('APPLE_MCP_')))),
    }));
    await callback(client);
  } finally {
    await client.close();
  }
}

function report(app: string, verified: string) {
  console.log('PASS ' + app.padEnd(10) + verified);
}

async function verify(client: Client, app: string) {
  const execute = (name: string, input: Row = {}) => step(client, name, app + '_' + name, input);
  if (app === 'whatsapp') {
    const chats = rows(await execute('list_chats', { limit: 1 }));
    assert.equal(typeof chats[0]?.id, 'string', 'Expected a local chat');
    const messages = rows(await execute('list_messages', { chatId: chats[0].id, limit: 1 }));
    if (messages.length) {
      const focused = row(await execute('message_context', { chatId: chats[0].id, messageId: messages[0].id }));
      assert.equal(row(focused.message).id, messages[0].id);
    }
    const recent = rows(await execute('list_messages', { limit: 1 }));
    assert.equal(typeof recent[0]?.id, 'string', 'Expected a cached message');
    const context = row(await execute('message_context', { chatId: recent[0].chatId, messageId: recent[0].id }));
    assert.equal(row(context.message).id, recent[0].id);
    rows(await execute('search_contacts', { query: marker, limit: 1 }));
    report(app, 'list cached chats and messages, read context, search contacts');
  }
  if (app === 'messages') {
    const chats = rows(await execute('list_chats', { limit: 1 }));
    assert.equal(typeof chats[0]?.id, 'number', 'Expected a recent chat');
    rows(await execute('history', { chatId: chats[0].id, limit: 1 }));
    rows(await execute('search', { query: marker, limit: 1 }));
    report(app, 'list chats, read history, search');
  }
  if (app === 'mail') {
    const mailboxes = await execute('list_mailboxes');
    const recent = await execute('list_messages', { mailbox: 'INBOX', limit: 1 });
    assert(mailboxes !== null && typeof mailboxes === 'object', 'Expected mailbox data');
    assert(recent !== null && typeof recent === 'object', 'Expected message data');
    const search = row(await execute('search', { mailbox: 'INBOX', query: marker, isRead: false, limit: 1 }));
    assert(Array.isArray(search.messages), 'Expected filtered message data');
    report(app, 'list mailboxes, read inbox summaries, search with unread filter');
  }
  if (app === 'notes') {
    const folders = await execute('list_folders');
    assert(folders !== null && typeof folders === 'object', 'Expected folder data');
    await execute('search', { query: marker, searchContent: false, limit: 1 });
    report(app, 'list folders and search');
    if (!writes) return;
    const paragraphs = 'First disposable paragraph.\n\nSecond disposable paragraph.';
    const created = row(await execute('create', { title: marker, content: paragraphs }));
    const id = created.id;
    assert.equal(typeof id, 'string', 'Creation did not return its note ID');
    try {
      const original = row(await execute('read', { id }));
      checkNote(original, paragraphs);
      const replacement = 'Updated disposable paragraph.\n\nAnother disposable paragraph.';
      await execute('update', { id, expectedContentHash: original.contentHash, content: replacement });
      checkNote(row(await execute('read', { id })), replacement);
      report(app, 'create, edit, and read back blank lines');
    } finally {
      const latest = row(await execute('read', { id }));
      await execute('delete', { id, expectedContentHash: latest.contentHash });
      report(app, 'move verified test note to Recently Deleted');
    }
  }
  if (app === 'reminders') {
    const lists = rows(await execute('list_lists'));
    assert.equal(typeof lists[0]?.id, 'string', 'Expected a reminder list');
    rows(await execute('list', { listId: lists[0].id }));
    report(app, 'list reminder lists and reminders');
    if (!writes) return;
    const created = row(await execute('create', { title: marker, listId: lists[0].id }));
    const id = created.id;
    assert.equal(typeof id, 'string', 'Creation did not return a reminder ID');
    try {
      assert.equal(row(await execute('read', { id })).title, marker);
      assert(rows(await execute('search', { query: marker })).some(item => item.id === id));
      await execute('update', { id, title: marker + ' updated' });
      assert.equal(row(await execute('read', { id })).title, marker + ' updated');
      await execute('complete', { id });
      const completed = rows(await execute('search', { query: marker, includeCompleted: true }));
      assert(completed.some(item => item.id === id && item.isCompleted === true), 'Expected a completed reminder');
      report(app, 'create, search, update, and complete');
    } finally {
      await execute('delete', { id });
      assert(!rows(await execute('search', { query: marker, includeCompleted: true })).some(item => item.id === id));
      report(app, 'delete and verify removal of test reminder');
    }
  }
  if (app === 'calendar') {
    const calendars = rows(await execute('list_calendars'));
    const preferred = process.env.APPLE_MCP_TEST_CALENDAR;
    const target = calendars.find(c => c.unique && c.writable && (!preferred || c.name === preferred));
    assert.equal(typeof target?.name, 'string', 'Expected a unique writable calendar');
    const calendarName = target!.name;
    const start = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const end = new Date(Date.parse(start) + 900_000).toISOString();
    rows(await execute('list_events', { calendarName, start, end }));
    report(app, 'list calendars and query an event time range');
    if (!writes) return;
    const created = row(await execute('create', { calendarName, title: marker, start, end }));
    const eventId = created.id;
    assert.equal(typeof eventId, 'string', 'Creation did not return an event ID');
    try {
      assert.equal(row(await execute('read', { calendarName, eventId })).title, marker);
      await execute('update', { calendarName, eventId, title: marker + ' updated' });
      assert.equal(row(await execute('read', { calendarName, eventId })).title, marker + ' updated');
      assert(rows(await execute('search', { calendarName, start, end, query: marker })).some(event => event.id === eventId));
      report(app, 'create, read, edit, and find the test event');
    } finally {
      await execute('delete', { calendarName, eventId });
      assert(!rows(await execute('search', { calendarName, start, end, query: marker })).some(event => event.id === eventId));
      report(app, 'delete and verify removal of test event');
    }
  }
}

function checkNote(note: Row, paragraphs: string) {
  assert.equal(typeof note.contentHash, 'string', 'Expected the note revision hash');
  const html = String(note.content ?? note.html ?? '');
  const [first, second] = paragraphs.split('\n\n');
  assert(html.includes(first) && html.includes(second), 'Both test paragraphs must persist');
  const between = html.slice(html.indexOf(first) + first.length, html.indexOf(second));
  const breaks = between.match(/<br\b[^>]*>|<\/(?:div|p)>/gi) ?? [];
  assert(breaks.length >= 2 || /<p\b[^>]*>\s*<\/p>/i.test(between),
    'Expected a saved paragraph break between test paragraphs');
}

let failed = false;
for (const app of selected.length ? selected : apps) {
  try {
    await using(app, client => verify(client, app));
  } catch (error) {
    failed = true;
    console.error('FAIL ' + app + ' ' + (error instanceof Error ? error.message : String(error)));
    if (writes && ['notes', 'reminders', 'calendar'].includes(app)) {
      console.error('Test cleanup label for ' + app + ': ' + marker);
    }
  }
}
if (failed) process.exitCode = 1;
