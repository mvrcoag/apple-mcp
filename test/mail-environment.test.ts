import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { mailEnvironment } from '../src/upstream.ts';

test('Mail child keeps configured access modes and loads a native-only configuration', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'apple-mcp-mail-mode-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const configured = join(dir, 'mail.json');
  await writeFile(configured, JSON.stringify({
    APPLE_MAIL_MCP_MODE: 'no_send',
    APPLE_MAIL_MCP_IMAP_USER: 'fixture@example.com',
    APPLE_MAIL_MCP_SMTP_USER: 'fixture@example.com',
  }));
  const env = await mailEnvironment({ APPLE_MAIL_MCP_CONFIG_FILE: configured });
  assert.equal(env.APPLE_MAIL_MCP_MODE, 'no_send');
  assert.notEqual(env.APPLE_MAIL_MCP_CONFIG_FILE, configured);
  assert.deepEqual(JSON.parse(await readFile(env.APPLE_MAIL_MCP_CONFIG_FILE, 'utf8')), {});
  assert.equal((await mailEnvironment({
    APPLE_MAIL_MCP_CONFIG_FILE: configured, APPLE_MAIL_MCP_MODE: ' READ_ONLY ',
  })).APPLE_MAIL_MCP_MODE, 'read_only');
  await assert.rejects(() => mailEnvironment({ APPLE_MAIL_MCP_MODE: 'misspelled' }));
  for (const invalid of [
    { APPLE_MAIL_MCP_MODE: null },
    { env: { APPLE_MAIL_MCP_MODE: 'read_only' } },
  ]) {
    await writeFile(configured, JSON.stringify(invalid));
    await assert.rejects(() => mailEnvironment({ APPLE_MAIL_MCP_CONFIG_FILE: configured }));
  }
});
