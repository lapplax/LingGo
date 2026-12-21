import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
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

function call(handle, name, args = {}, expectedError = false) {
  const response = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const data = JSON.parse(response.result.content[0].text);
  assert.equal(response.result.isError, expectedError, JSON.stringify(data));
  return data;
}

function withHost(run) {
  const host = mkdtempSync(join(tmpdir(), 'linggo-mcp-host-'));
  try { return run(host); }
  finally { rmSync(host, { recursive: true, force: true }); }
}

test('linggo-mcp stdio 六工具实跑：list/get/plan/add/sync/verify', () => withHost((host) => {
  writeFileSync(join(host, 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0' } }));
  const requests = [
    { method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    ...[
      ['linggo_list_items', {}],
      ['linggo_get_item', { itemId: 'ui-tokens', includeSource: true }],
      ['linggo_plan_install', { targetDir: host, items: ['ui-tokens'] }],
      ['linggo_add_items', { targetDir: host, items: ['ui-tokens'] }],
      ['linggo_sync', { targetDir: host }],
      ['linggo_verify_and_diff', { targetDir: host }],
    ].map(([name, args]) => ({ method: 'tools/call', params: { name, arguments: args } })),
  ].map((req, id) => ({ jsonrpc: '2.0', id, ...req }));
  const child = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/linggo-mcp.mjs')], {
    input: requests.map((req) => JSON.stringify(req)).join('\n') + '\n',
    encoding: 'utf8', timeout: 8000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  const responses = child.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(responses.length, requests.length);
  const data = responses.slice(1).map((response, index) => {
    assert.equal(response.id, index + 1);
    assert.equal(response.result.isError, false, response.result.content[0].text);
    return JSON.parse(response.result.content[0].text);
  });
  const [listed, detail, plan, added, synced, verified] = data;
  assert.equal(listed.total, listed.items.length);
  assert.deepEqual(detail.resolvedClosure, ['dot-wipe', 'ui-tokens']);
  assert.ok(detail.files.some((f) => f.source === 'ui/effects/LingGoDotWipeOverlay.tsx'));
  assert.ok(detail.sources.some((f) => f.content?.includes('--bbg-surface')));
  assert.equal(plan.dryRun, true);
  assert.deepEqual(plan.resolvedItems, detail.resolvedClosure);
  assert.equal(plan.fileCount, detail.files.length);
  assert.deepEqual(plan.files.map((f) => f.target), added.plannedWrites.map((f) => f.target));
  assert.ok(added.written.length > 0);
  assert.deepEqual(added.written, plan.files.map(f => f.target));
  for (const path of added.written) assert.ok(existsSync(join(host, path)), path);
  assert.equal(added.lockWritten, true);
  assert.ok(existsSync(join(host, 'src/app/tokens.css')));
  assert.ok(existsSync(join(host, 'linggo.lock.json')));
  assert.equal(synced.blockedByDirty, false);
  assert.deepEqual(synced.toUpdate, []);
  assert.equal(verified.ok, true);
  assert.deepEqual(verified.diff.modified, []);
  assert.deepEqual(verified.diff.missing, []);
}));

test('linggo-mcp 预演报告必填、可选及系统依赖且不写盘', () => withHost((host) => {
  const handle = createMcpHandler(REPO_ROOT);
  writeFileSync(join(host, 'package.json'), JSON.stringify({ devDependencies: { sharp: '^0.34.0' }, peerDependencies: { lucide: '*' } }));
  const plan = call(handle, 'linggo_plan_install', {
    targetDir: host, items: ['core-starter', 'addon-doc-parser', 'addon-vision-hybrid'],
  });
  assert.ok(plan.resolvedItems.includes('core'));
  assert.ok(plan.missingDependencies.includes('zod'));
  assert.ok(plan.missingDependencies.includes('@earendil-works/pi-agent-core'));
  assert.ok(!plan.missingDependencies.includes('sharp'));
  assert.deepEqual(plan.installedDependencies, ['sharp']);
  assert.deepEqual(plan.depCheck.missingOptional, ['exceljs', 'mammoth', 'unpdf']);
  assert.ok(plan.depCheck.systemDependencies.includes('python3'));
  assert.deepEqual(readdirSync(host), ['package.json']);
  const dry = call(handle, 'linggo_add_items', { targetDir: host, items: ['ui-tokens'], dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.lockWritten, false);
  assert.deepEqual(dry.written, []);
  assert.deepEqual(readdirSync(host), ['package.json']);
}));

test('linggo-mcp 无 package.json 不虚报已安装依赖', () => withHost((host) => {
  const plan = call(createMcpHandler(REPO_ROOT), 'linggo_plan_install', { targetDir: host, items: ['core'] });
  assert.equal(plan.depCheck.hasPackageJson, false);
  assert.deepEqual(plan.installedDependencies, []);
  assert.deepEqual(readdirSync(host), []);
}));

test('linggo-mcp 冲突、宿主自改保护、强制同步备份及 diff 检测', () => withHost((host) => {
  const handle = createMcpHandler(REPO_ROOT);
  call(handle, 'linggo_add_items', { targetDir: host, items: ['ui-tokens'] });
  const tokens = join(host, 'src/app/tokens.css');
  const original = readFileSync(tokens, 'utf8');
  const conflict = call(handle, 'linggo_plan_install', { targetDir: host, items: ['ui-tokens'] }, true);
  assert.match(conflict.error, /目标文件已存在/);
  writeFileSync(tokens, original + '\n/* host change */');
  const diff = call(handle, 'linggo_verify_and_diff', { targetDir: host });
  assert.ok(diff.diff.dirty.includes('src/app/tokens.css'));
  const preview = call(handle, 'linggo_sync', { targetDir: host, dryRun: true });
  assert.equal(preview.blockedByDirty, true);
  call(handle, 'linggo_sync', { targetDir: host }, true);
  assert.ok(readFileSync(tokens, 'utf8').includes('host change'));
  const synced = call(handle, 'linggo_sync', { targetDir: host, force: true });
  assert.equal(readFileSync(tokens, 'utf8'), original);
  assert.ok(readFileSync(join(synced.backupDir, 'src/app/tokens.css'), 'utf8').includes('host change'));
  assert.deepEqual(call(handle, 'linggo_verify_and_diff', { targetDir: host }).diff.modified, []);
}));

test('linggo-mcp 源码按 source/target 选择，依赖闭包和截断标记准确', () => withHost((repo) => {
  writeFileSync(join(repo, 'big.txt'), 'x'.repeat(25000));
  writeFileSync(join(repo, 'dep.txt'), 'dependency source');
  writeFileSync(join(repo, 'registry.json'), JSON.stringify({ version: 'test', items: {
    dep: { files: [{ source: 'dep.txt', target: 'src/dep.txt' }] },
    main: { registryDependencies: ['dep'], files: [{ source: 'big.txt', target: 'src/big.txt' }] },
  } }));
  const handle = createMcpHandler(repo);
  const detail = call(handle, 'linggo_get_item', { itemId: 'main', includeSource: true });
  assert.equal(detail.files.length, 2);
  assert.equal(detail.truncated, true);
  assert.equal(detail.sources.reduce((sum, f) => sum + f.content.length, 0), 24000);
  const selected = call(handle, 'linggo_get_item', { itemId: 'main', filePath: 'src/big.txt' });
  assert.equal(selected.sources.length, 1);
  assert.equal(selected.sources[0].content.length, 24000);
  assert.equal(selected.truncated, true);
  assert.equal(call(handle, 'linggo_get_item', { itemId: 'main', filePath: 'dep.txt' }).sources[0].content, 'dependency source');
}));

test('linggo-mcp 预演遵循锁文件 pathMap，安装跳过未修改的已安装传递依赖', () => withHost((host) => {
  const handle = createMcpHandler(REPO_ROOT);
  call(handle, 'linggo_add_items', { targetDir: host, items: ['dot-wipe'] });
  const path = join(host, 'linggo.lock.json');
  const lock = JSON.parse(readFileSync(path, 'utf8'));
  lock.pathMap = { 'src/app/tokens.css': 'assets/tokens.css' };
  writeFileSync(path, JSON.stringify(lock));
  const plan = call(handle, 'linggo_plan_install', { targetDir: host, items: ['ui-tokens'] });
  assert.ok(plan.files.some((f) => f.target === 'assets/tokens.css'));
  assert.ok(!plan.files.some((f) => f.source === 'ui/effects/LingGoDotWipeOverlay.tsx'));
  const added = call(handle, 'linggo_add_items', { targetDir: host, items: ['ui-tokens'] });
  assert.deepEqual(plan.files.map((f) => f.target), added.plannedWrites.map((f) => f.target));
  assert.ok(existsSync(join(host, 'assets/tokens.css')));
}));

test('linggo-mcp 非法参数拒绝执行，错误以工具错误返回', () => withHost((host) => {
  const handle = createMcpHandler(REPO_ROOT);
  const cases = [
    ['linggo_unknown', {}],
    ['linggo_get_item', { itemId: 'does-not-exist' }],
    ['linggo_list_items', { framework: 'unsupported' }],
    ['linggo_list_items', null],
    ['linggo_add_items', { targetDir: host, items: ['ui-tokens'], force: 'false' }],
    ['linggo_add_items', { targetDir: host, items: [] }],
    ['linggo_plan_install', { targetDir: '.', items: ['ui-tokens'] }],
    ['linggo_get_item', {}],
  ];
  for (const [name, args] of cases) {
    assert.ok(call(handle, name, args, true).error);
  }
  assert.deepEqual(readdirSync(host), []);
  const verified = call(handle, 'linggo_verify_and_diff', { targetDir: host });
  assert.equal(verified.ok, false);
  assert.equal(verified.diff, null);
  assert.match(verified.diffError, /缺少锁文件/);
}));
