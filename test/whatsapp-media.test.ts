import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { downloadAttachment } from '../src/native/whatsapp-media.ts';

test('attachment download uses only the v2 loopback endpoint and validates the message-specific path', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'apple-mcp-media-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const dir = await realpath(temp);
  const cache = join(dir, 'mcp-media-v2');
  await mkdir(cache);
  const input = { chatId: 'fixture@g.us', messageId: 'message-1' };
  const env = { APPLE_MCP_WHATSAPP_DB: join(dir, 'messages.db') };
  const digest = createHash('sha256').update('fixture@g.us\0message-1').digest('hex');
  const correct = join(cache, digest + '.pdf');
  const otherMessage = join(cache, 'a'.repeat(64) + '.pdf');
  const outside = join(dir, digest + '.pdf');
  await writeFile(correct, 'fixture attachment');
  await writeFile(outside, 'not the attachment');
  await writeFile(otherMessage, 'another attachment');
  const fake = (path: string) => async () => Response.json({ success: true, path });
  const checked: typeof fetch = async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:8080/api/download-v2');
    assert.equal(options?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(options?.body)), { chat_jid: input.chatId, message_id: input.messageId });
    return fake(correct)();
  };

  assert.deepEqual(await downloadAttachment(env, input, undefined, checked), { success: true, file_path: correct });
  await assert.rejects(() => downloadAttachment(env, input, undefined, fake(outside)), /did not match/);
  await assert.rejects(() => downloadAttachment(env, input, undefined, fake(otherMessage)), /did not match/);
  await assert.rejects(() => downloadAttachment(env, input, undefined, async () =>
    new Response(null, { status: 404 })), /Apply the WhatsApp bridge download patch/);
  const alias = join(cache, digest + '.png');
  await symlink(outside, alias);
  await assert.rejects(() => downloadAttachment(env, input, undefined, fake(alias)), /did not match/);
});
