import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('production WhatsApp send tolerates noisy startup diagnostics and classifies its reply', async () => {
  const client = new Client({ name: 'fixture-client', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['src/server.ts', 'whatsapp'], stderr: 'pipe',
      env: {
        APPLE_MCP_WHATSAPP_COMMAND: JSON.stringify({ command: process.execPath, args: ['test/fixture-upstream.ts', '--noisy'] }),
      },
    }));
    const send = async (recipient: string) => client.callTool({
      name: 'whatsapp_send_text', arguments: { recipient, message: 'A fixture send never leaves this process tree.' },
    });
    const success = await send('+15551234567');
    assert.deepEqual(success.structuredContent, { data: {
      name: 'send_message', args: { recipient: '15551234567', message: 'A fixture send never leaves this process tree.' },
    } });
    const failed = await send('+15550000000');
    assert.equal(failed.isError, true);
    assert.equal(failed.structuredContent, undefined);
  } finally { await client.close(); }
});

test('production MCP forwards client cancellation to the waiting upstream operation', async t => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { setTimeout } = await import('node:timers/promises');
  const dir = await mkdtemp(join(tmpdir(), 'apple-mcp-cancel-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const probe = join(dir, 'state');
  const client = new Client({ name: 'fixture-client', version: '1.0.0' });

  async function waitFor(state: string) {
    for (let i = 0; i < 120; i++) {
      if (await readFile(probe, 'utf8').catch(() => '') === state) return;
      await setTimeout(25);
    }
    assert.fail('Expected upstream fixture state ' + state);
  }

  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['src/server.ts', 'whatsapp'], stderr: 'pipe',
      env: {
        APPLE_MCP_WHATSAPP_COMMAND: JSON.stringify({ command: process.execPath, args: ['test/fixture-upstream.ts', probe] }),
      },
    }));
    const abort = new AbortController();
    const pending = client.callTool({
      name: 'whatsapp_send_text',
      arguments: { recipient: '+15551234567', message: 'hold for cancellation' },
    }, undefined, { signal: abort.signal });
    const rejected = assert.rejects(pending);
    await waitFor('ready');
    abort.abort(new Error('cancel fixture request'));
    await rejected;
    await waitFor('cancelled');
  } finally { await client.close(); }
});
