import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { decode } from '../src/core.ts';

async function connect(app: string, path = 'test/fixture-server.ts') {
  const client = new Client({ name: 'suite-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [path, app], stderr: 'pipe',
  }));
  return client;
}

const calendarName = 'Fixture calendar';
const eventId = 'fixture-event';
const start = '2026-11-28T09:00:00-06:00';
const end = '2026-11-28T10:00:00-06:00';
const id = '12345678-1234-1234-1234-123456789abc';
const expectedContentHash = 'sha256:' + 'a'.repeat(64);
const noteRevision = { id, expectedContentHash };
const email = { to: ['test@example.com'], subject: 'Fixture subject', body: 'Hello' };
const recipient = '+15551234567';
const attachment = '/tmp/fixture.txt';

const cases = {
  calendar: {
    list_calendars: [{}, 'calendars'],
    list_events: [{ start, end }, 'list'],
    search: [{ start, end, query: 'fixture' }, 'list'],
    read: [{ calendarName, eventId }, 'read'],
    create: [{ calendarName, title: 'Fixture', start, end }, 'create'],
    update: [{ calendarName, eventId, title: 'New title' }, 'update'],
    delete: [{ calendarName, eventId }, 'delete'],
  },
  mail: {
    list_mailboxes: [{}, 'list-mailboxes'],
    list_messages: [{ mailbox: 'Inbox', page: 2, limit: 10 }, 'list-messages'],
    search: [{ query: 'fixture', isRead: false, dateFrom: '2026-11-01', limit: 10 }, 'search-messages'],
    read: [{ id }, 'get-message'],
    create_draft: [email, 'create-draft'],
    send: [email, 'send-email'],
    reply: [{ id, body: 'Fixture reply', send: true }, 'reply-to-message'],
    list_attachments: [{ id }, 'list-attachments'],
  },
  messages: {
    list_chats: [{ limit: 1 }, 'chats'],
    history: [{ chatId: 17 }, 'history'],
    search: [{ query: 'fixture' }, 'search'],
    send: [{ to: recipient, text: 'fixture' }, 'send'],
  },
  notes: {
    list_folders: [{}, 'list-folders'],
    search: [{ query: 'fixture' }, 'search-notes'],
    read: [{ id }, 'get-note-content'],
    create: [{ title: 'Fixture', content: 'Paragraph 1\n\nParagraph 2' }, 'create-note'],
    update: [{ ...noteRevision, title: 'Renamed', content: 'Updated' }, 'update-note'],
    delete: [noteRevision, 'delete-note'],
  },
  reminders: {
    list_lists: [{}, 'list'],
    list: [{ listId: id }, 'list'],
    search: [{ query: '--dry-run' }, 'search'],
    read: [{ id }, 'info'],
    create: [{ title: 'Fixture', listId: id }, 'add'],
    update: [{ id, due: null }, 'edit'],
    complete: [{ id }, 'complete'],
    delete: [{ id }, 'delete'],
  },
  whatsapp: {
    search_contacts: [{ query: 'fixture' }, 'contacts'],
    list_chats: [{ limit: 1 }, 'chats'],
    list_messages: [{ chatId: 'test@g.us', query: 'fixture' }, 'messages'],
    message_context: [{ messageId: id, chatId: 'test@g.us' }, 'context'],
    send_text: [{ recipient, message: 'fixture' }, 'send_message'],
    send_file: [{ recipient, file: attachment }, 'send_file'],
    send_voice: [{ recipient, file: attachment }, 'send_audio_message'],
    download_attachment: [{ messageId: id, chatId: 'test@g.us' }, 'download-v2'],
  },
} as const;

for (const [app, operations] of Object.entries(cases)) {
  test(app + ' publishes one tool per case through production stdio', async () => {
    const client = await connect(app, 'src/server.ts');
    try {
      const tools = (await client.listTools()).tools;
      assert.deepEqual(tools.map(x => x.name).sort(),
        Object.keys(operations).map(operation => app + '_' + operation).sort());
      assert(tools.every(tool => tool.inputSchema.type === 'object' && tool.annotations && tool.description));
    } finally { await client.close(); }
  });

  for (const [operation, [args, target]] of Object.entries(operations)) {
    test(app + ' routes ' + operation + ' over MCP with fixtures', async () => {
      const client = await connect(app);
      try {
        const result = await client.callTool({ name: app + '_' + operation, arguments: args });
        assert.equal(result.isError, undefined, JSON.stringify(result.content));
        const data = (result.structuredContent as { data?: unknown } | undefined)?.data;
        const call = (Array.isArray(data) ? data[0] : data) as {
          tool?: string; executable?: string; args: string[] | Record<string, unknown>;
        };
        assert(call);
        if (call.tool) assert.equal(call.tool, target);
        else {
          assert(Array.isArray(call.args));
          assert.equal(app === 'calendar' ? call.args[3] : call.args[0], target);
          assert.equal(call.executable, app === 'calendar' ? '/usr/bin/osascript' : app === 'messages' ? 'imsg' : 'remindctl');
        }
        if (app === 'notes' && operation === 'create') {
          assert.deepEqual(call.args, { ...args, format: 'plaintext' });
        }
        if (app === 'notes' && operation === 'update') {
          assert.deepEqual(call.args, { ...noteRevision, newTitle: 'Renamed', newContent: 'Updated', format: 'plaintext' });
        }
        if (app === 'mail' && operation === 'search') {
          assert.deepEqual(call.args, { query: 'fixture', isRead: false, dateFrom: '2026-11-01', limit: 10 });
        }
        if (app === 'mail' && operation === 'list_messages') {
          assert.deepEqual(call.args, { mailbox: 'Inbox', limit: 10, offset: 20 });
        }
        if (app === 'mail' && operation === 'send') assert.deepEqual(call.args, { ...email, transport: 'applescript' });
        if (app === 'messages' && operation === 'send') {
          assert.deepEqual(call.args, ['send', '--json', '--to', recipient, '--text', 'fixture', '--service', 'auto']);
        }
        if (app === 'reminders' && operation === 'search') {
          assert.deepEqual(call.args, ['search', '--json', '--no-input', '--', '--dry-run']);
        }
        if (app === 'reminders' && operation === 'update') {
          assert.deepEqual(call.args, ['edit', '--json', '--no-input', id, '--clear-due']);
        }
        if (app === 'whatsapp' && operation === 'send_text') {
          assert.deepEqual(call.args, { recipient: '15551234567', message: 'fixture' });
        }
      } finally { await client.close(); }
    });
  }
}

test('rejects invalid destination, unsafe reminder selectors, and reversed calendar times before dispatch', async () => {
  const trials = [
    ['messages', 'messages_send', { to: recipient, chatId: 1, text: 'fixture' }],
    ['reminders', 'reminders_delete', { id: '1' }],
    ['reminders', 'reminders_delete', { id: '0000000000000000001' }],
    ['reminders', 'reminders_complete', { id: '12345678-1234-1234' }],
    ['reminders', 'reminders_delete', { id: '00000000-1234-1234-1234-123456789abc' }],
    ['messages', 'messages_search', { query: '-budget' }],
    ['messages', 'messages_send', { to: recipient, text: '- agenda' }],
    ['calendar', 'calendar_create', { calendarName, title: 'fixture', start: end, end: start }],
    ['calendar', 'calendar_create', { calendarName, title: 'fixture', start, end, notes: '界'.repeat(200_000) }],
    ['mail', 'mail_search', { query: 'fixture', page: 10 }],
  ] as const;
  for (const [app, name, args] of trials) {
    const client = await connect(app);
    try {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent, undefined);
    } finally { await client.close(); }
  }
});

test('distinguishes application errors from successful empty reads', async () => {
  const client = await connect('messages');
  try {
    const result = await client.callTool({ name: 'messages_search', arguments: { query: 'fixture-failure' } });
    assert.equal(result.isError, true);
  } finally { await client.close(); }
  assert.deepEqual(decode(''), []);
  assert.deepEqual(decode('{"id":1}\n{"id":2}\n'), [{ id: 1 }, { id: 2 }]);
});
