import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createMcpHandler } from './linggo-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

test('linggo-mcp 协议握手与工具清单返回完整 6 个工具', () => {
  const handle = createMcpHandler(REPO_ROOT);

  const initRes = handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test', version: '1.0' } },
  });
  assert.equal(initRes.result.serverInfo.name, 'linggo-mcp');
  assert.equal(initRes.result.protocolVersion, '2024-11-05');

  const notifRes = handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notifRes, null);

  const listRes = handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = listRes.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    'linggo_list_items',
    'linggo_get_item',
    'linggo_plan_install',
    'linggo_add_items',
    'linggo_sync',
    'linggo_verify_and_diff',
  ]);
});

test('linggo-mcp 支持按跨框架/Mantine 过滤并读取源码详情', () => {
  const handle = createMcpHandler(REPO_ROOT);

  const agnRes = handle({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'linggo_list_items', arguments: { framework: 'agnostic' } },
  });
  assert.equal(agnRes.result.isError, false);
  const agnData = JSON.parse(agnRes.result.content[0].text);
  const agnIds = agnData.items.map((i) => i.id);
  assert.ok(agnIds.includes('ui-tokens'));
  assert.ok(agnIds.includes('core'));
  assert.ok(agnIds.includes('addon-live-viewport'));
  assert.ok(!agnIds.includes('ui-mantine'));
  assert.ok(!agnIds.includes('ui-controls'));

  const detailRes = handle({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'linggo_get_item',
      arguments: { itemId: 'ui-tokens', filePath: 'ui/styles/tokens.css' },
    },
  });
  assert.equal(detailRes.result.isError, false);
  const detail = JSON.parse(detailRes.result.content[0].text);
  assert.equal(detail.framework, 'agnostic');
  assert.equal(detail.sources.length, 1);
  assert.ok(detail.sources[0].content.includes('--bbg-surface'));
});

test('linggo-mcp 沙箱端到端闭环：plan -> add -> verify_and_diff（stdio 子进程实跑）', async () => {
  const tmpHost = mkdtempSync(join(tmpdir(), 'linggo-mcp-host-'));
  try {
    mkdirSync(join(tmpHost, 'src/app'), { recursive: true });
    writeFileSync(
      join(tmpHost, 'package.json'),
      JSON.stringify({ name: 'shadcn-test-host', dependencies: { react: '^19.0.0' } }, null, 2)
    );

    const child = spawn(process.execPath, [join(REPO_ROOT, 'scripts/linggo-mcp.mjs')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const responses = [];
    let buf = '';
    const waitForCount = (n) =>
      new Promise((resolvePromise, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${n} MCP replies`)), 8000);
        const check = () => {
          if (responses.length >= n) {
            clearTimeout(timer);
            resolvePromise();
          }
        };
        child.stdout.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          let idx;
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (line) responses.push(JSON.parse(line));
          }
          check();
        });
        check();
      });

    const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);

    send({ jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
    send({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'linggo_plan_install',
        arguments: { targetDir: tmpHost, items: ['ui-tokens'] },
      },
    });
    send({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: {
        name: 'linggo_add_items',
        arguments: { targetDir: tmpHost, items: ['ui-tokens'] },
      },
    });
    send({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'linggo_verify_and_diff',
        arguments: { targetDir: tmpHost },
      },
    });

    await waitForCount(4);
    child.stdin.end();
    await new Promise((r) => child.once('exit', r));

    const plan = JSON.parse(responses.find((r) => r.id === 11).result.content[0].text);
    assert.equal(plan.dryRun, true);
    assert.ok(plan.resolvedItems.includes('ui-tokens'));
    assert.ok(plan.resolvedItems.includes('dot-wipe'));

    const added = JSON.parse(responses.find((r) => r.id === 12).result.content[0].text);
    assert.ok(added.written.length > 0);
    assert.ok(existsSync(join(tmpHost, 'src/app/tokens.css')));
    assert.ok(existsSync(join(tmpHost, 'linggo.lock.json')));

    const verified = JSON.parse(responses.find((r) => r.id === 13).result.content[0].text);
    assert.equal(verified.ok, true);
    assert.equal(verified.diff.modified.length, 0);
    assert.equal(verified.diff.missing.length, 0);
  } finally {
    rmSync(tmpHost, { recursive: true, force: true });
  }
});
