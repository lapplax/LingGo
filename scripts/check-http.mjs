// Run from a disposable, already built consumer project. No external gateway is used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

const calls = [];
const model = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  calls.push(JSON.parse(body));
  const step = calls.length;
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const event = (type, fields) => res.write('data: ' + JSON.stringify({ type, ...fields }) + '\n\n');
  const response = { id: 'resp_' + step, status: 'completed', model: 'local-test' };
  event('response.created', { response });
  if (step === 3) return; // Keep the second turn open for stop/reconnect.
  const output = step === 1 ? [
    { id: 'fc_1', call_id: 'call_1', type: 'function_call', name: 'workspace_get_summary', arguments: '{}' },
    { id: 'fc_2', call_id: 'call_2', type: 'function_call', name: 'workspace_delete_record', arguments: '{"recordId":"demo"}' },
  ] : [{ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ready', annotations: [] }] }];
  output.forEach((item, output_index) => {
    event('response.output_item.added', { output_index, item: item.type === 'message' ? { ...item, content: [] } : { ...item, arguments: '' } });
    if (item.type === 'message') event('response.output_text.delta', { output_index, content_index: 0, delta: 'ready' });
    event('response.output_item.done', { output_index, item });
  });
  event('response.completed', { response: { ...response, output, usage: { input_tokens: 10, output_tokens: 3, total_tokens: 13 } } });
  res.end();
});

const mockPort = await listen(model);
const portProbe = createServer();
const port = await listen(portProbe);
await new Promise(resolve => portProbe.close(resolve));
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
  env: {
    PATH: process.env.PATH, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    AI_API_BASE_URL: 'http://127.0.0.1:' + mockPort + '/v1', AI_MODEL: 'local-test',
    AI_API_KEY: randomUUID(), AI_VISION_ENABLED: 'false',
  },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:' + port;
const request = (path, body) => fetch(base + '/api/linggo/' + path, {
  signal: AbortSignal.timeout(15000),
  ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
});
async function events(response) {
  const raw = await response.text();
  assert.equal(response.status, 200, raw);
  return raw.trim().split('\n').map(line => JSON.parse(line));
}
try {
  for (let i = 0; ; i++) {
    assert.equal(server.exitCode, null);
    try {
      const page = await fetch(base, { signal: AbortSignal.timeout(5000) });
      assert.equal(page.status, 200);
      assert.match(await page.text(), /灵构独立接入示例/);
      break;
    } catch (err) {
      if (i >= 100 || err.cause?.code !== 'ECONNREFUSED') throw err;
      await delay(100);
    }
  }
  if (process.env.LINGGO_CHROME) {
    const { chromium } = createRequire(process.cwd() + '/package.json')('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.LINGGO_CHROME, headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.goto(base);
      await page.getByTitle('打开灵构').click({ timeout: 8000 });
      const drawer = page.getByRole('dialog').first();
      await drawer.waitFor({ timeout: 8000 });
      await drawer.evaluate(async node => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.all(node.getAnimations({ subtree: false }).map(animation => animation.finished));
      });
      await page.waitForFunction(() => {
        const bounds = document.querySelector('[role="dialog"]')?.getBoundingClientRect();
        return bounds && bounds.width > 300 && bounds.right <= innerWidth + 1 && bounds.left >= 0;
      }, undefined, { timeout: 5000 });
      assert.match(await drawer.innerText(), /灵构|LingGo/);
      assert.deepEqual(errors, []);
      if (process.env.LINGGO_SCREENSHOT) await page.screenshot({ path: process.env.LINGGO_SCREENSHOT });
      console.log('PASS consumer UI: real Chrome opened drawer');
    } finally {
      await browser.close();
    }
  }
  const first = await events(await request('chat', { message: 'check tools' }));
  assert.equal(first.at(-1)?.type, 'done', JSON.stringify(first));
  const id = first[0].conversationId;
  const path = 'conversations/' + id;
  const read = async () => (await request(path)).json();
  const results = first.filter(item => item.type === 'tool_result').map(item => item.event);
  assert.deepEqual(results.map(item => item.status).sort(), ['completed', 'pending_confirmation']);
  assert.equal(first.at(-1).draftWritten, false);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].input.filter(item => item.type === 'function_call_output').length, 2);
  const pending = first.find(item => item.type === 'pending_action').action;
  const saved = (await read()).messages.at(-1);
  assert.equal(saved.content, 'ready');
  assert.equal(saved.runStats.totalTokens, 26);
  assert.deepEqual(saved.pendingActions, [pending]);
  assert.equal(pending.conversationId, id);
  assert.equal(pending.messageId, saved.id);
  const confirm = decision => request('confirm', { actionId: pending.id, decision });
  assert.equal((await confirm('invalid')).status, 400);
  const pair = await Promise.all([confirm('confirm'), confirm('confirm')]);
  assert.deepEqual(pair.map(item => item.status).sort(), [200, 409]);
  assert.equal((await pair.find(item => item.ok).json()).writtenToDraft, true);
  assert.equal((await read()).messages.at(-1).pendingActions[0].status, 'confirmed');
  const second = await request('chat', { message: 'hold', conversationId: id });
  assert.equal(second.status, 200);
  await second.body.cancel();
  for (let i = 0; i < 100 && calls.length < 3; i++) await delay(50);
  assert.equal(calls.length, 3);
  assert.ok((await read()).activeRun);
  assert.equal((await request('chat', { message: 'duplicate', conversationId: id })).status, 409);
  const reconnect = await request(path + '/stream');
  assert.equal((await (await request(path + '/stop', {})).json()).stopped, true);
  const stopped = await events(reconnect);
  assert.equal(stopped[0].conversationId, id);
  assert.equal(stopped.at(-1).type, 'error');
  assert.match(stopped.at(-1).message, /停止/);
  const final = await read();
  assert.equal(final.activeRun, null);
  assert.deepEqual(final.messages.map(m => m.role), ['user', 'assistant', 'user']);
  assert.equal(calls.length, 3);
  console.log('PASS consumer HTTP: page, chat, tool results, pending, confirm once, history, reconnect, stop');
} finally {
  model.closeAllConnections();
  model.close();
  if (server.exitCode === null && !server.signalCode) {
    server.kill('SIGTERM');
    const timeout = setTimeout(() => server.kill('SIGKILL'), 5000);
    await once(server, 'exit');
    clearTimeout(timeout);
  }
}
