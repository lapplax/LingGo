import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildRegistryDist } from './build-registry-dist.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const cliPath = join(repoRoot, 'scripts/linggo.mjs');
const mcpPath = join(repoRoot, 'scripts/linggo-mcp.mjs');

function sha256File(absPath) {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex');
}

async function runCli(args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [cliPath, ...args], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });
    return { status: 0, stdout, stderr };
  } catch (err) {
    return {
      status: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout || '',
      stderr: err.stderr || '',
    };
  }
}

async function startStaticRegistryServer(distDir, requiredToken) {
  const server = createServer((req, res) => {
    if (requiredToken && req.headers.authorization !== `Bearer ${requiredToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    const reqPath = new URL(req.url || '/', 'http://127.0.0.1').pathname.replace(/^\/+/, '');
    const safeAbs = resolve(distDir, reqPath || 'index.json');
    if (!safeAbs.startsWith(resolve(distDir)) || !existsSync(safeAbs)) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }

    const contentType =
      extname(safeAbs) === '.json'
        ? 'application/json; charset=utf-8'
        : 'text/plain; charset=utf-8';
    res.writeHead(200, { 'content-type': contentType });
    res.end(readFileSync(safeAbs));
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  };
}

async function runMcpSession(requests, env = {}) {
  return new Promise((resolveSession, rejectSession) => {
    const child = spawn(process.execPath, [mcpPath], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', rejectSession);
    child.on('close', (code) => {
      if (code !== 0 && stdout.trim() === '') {
        rejectSession(new Error(`MCP process exited ${code}: ${stderr}`));
        return;
      }
      const replies = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      resolveSession({ replies, stderr, code });
    });

    for (const msg of requests) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
    child.stdin.end();
  });
}

test('静态 Registry 构建产物完整性校验（index / registry / llms.txt / utf8 + base64）', () => {
  const distDir = mkdtempSync(join(tmpdir(), 'linggo-dist-test-'));
  try {
    const res = buildRegistryDist({ repoRoot, outDir: distDir });
    const repoRegistry = JSON.parse(readFileSync(join(repoRoot, 'registry.json'), 'utf8'));
    const distIndex = JSON.parse(readFileSync(join(distDir, 'index.json'), 'utf8'));
    const distRegistry = JSON.parse(readFileSync(join(distDir, 'registry.json'), 'utf8'));
    const llmsTxt = readFileSync(join(distDir, 'llms.txt'), 'utf8');

    assert.equal(res.itemCount, 23);
    assert.equal(Object.keys(distIndex.items).length, 23);
    assert.deepEqual(distRegistry, repoRegistry);
    assert.match(llmsTxt, /LingGo Registry/);

    const uiTokens = JSON.parse(readFileSync(join(distDir, 'items/ui-tokens.json'), 'utf8'));
    const logoEntry = uiTokens.files.find((f) => f.source === 'ui/assets/logo-mark.png');
    assert.ok(logoEntry, 'ui-tokens should contain ui/assets/logo-mark.png');
    assert.equal(logoEntry.encoding, 'base64');
    assert.equal(logoEntry.sha256, sha256File(join(repoRoot, 'ui/assets/logo-mark.png')));

    const serverItem = JSON.parse(readFileSync(join(distDir, 'items/server.json'), 'utf8'));
    const serverIndex = serverItem.files.find((f) => f.source === 'src/lib/linggo-server/index.ts');
    assert.ok(serverIndex, 'server should contain src/lib/linggo-server/index.ts');
    assert.equal(serverIndex.encoding, 'utf8');
    assert.equal(serverIndex.sha256, sha256File(join(repoRoot, 'src/lib/linggo-server/index.ts')));
  } finally {
    rmSync(distDir, { recursive: true, force: true });
  }
});

test('远程 HTTP Registry CLI 闭环：鉴权、init 自动记忆、add/diff/verify、防篡改与 push-back 拒绝', async (t) => {
  const distDir = mkdtempSync(join(tmpdir(), 'linggo-remote-dist-'));
  const hostDir = mkdtempSync(join(tmpdir(), 'linggo-remote-host-'));
  const tamperHostDir = mkdtempSync(join(tmpdir(), 'linggo-remote-tamper-'));
  const token = 'secret-test-token';
  const server = await startStaticRegistryServer(distDir, token);

  t.after(async () => {
    await server.close();
    rmSync(distDir, { recursive: true, force: true });
    rmSync(hostDir, { recursive: true, force: true });
    rmSync(tamperHostDir, { recursive: true, force: true });
  });

  buildRegistryDist({ repoRoot, outDir: distDir });

  // 1. 携带 Token 的 list 成功且无 Token 时返回 401
  const okList = await runCli(['list', '--registry', server.baseUrl], {
    LINGGO_REGISTRY_TOKEN: token,
  });
  assert.equal(okList.status, 0, okList.stderr);
  assert.match(okList.stdout, /共 23 项/);

  const unauthList = await runCli(['list', '--registry', server.baseUrl], {
    LINGGO_REGISTRY_TOKEN: '',
  });
  assert.notEqual(unauthList.status, 0);
  assert.match(unauthList.stderr, /401/);

  // 2. init 保存 registry 到 linggo.config.json，后续 add/diff/verify 无需再传 --registry
  const initRes = await runCli([
    'init',
    '--target',
    hostDir,
    '--profile',
    'headless',
    '--registry',
    server.baseUrl,
  ]);
  assert.equal(initRes.status, 0, initRes.stderr);
  const cfg = JSON.parse(readFileSync(join(hostDir, 'linggo.config.json'), 'utf8'));
  assert.equal(cfg.registry, server.baseUrl);
  assert.equal(cfg.mode, 'headless');

  const addRes = await runCli(['add', 'server', 'addon-tool-loopback', '--target', hostDir], {
    LINGGO_REGISTRY_TOKEN: token,
  });
  assert.equal(addRes.status, 0, addRes.stderr);
  assert.ok(existsSync(join(hostDir, 'src/lib/linggo-server/index.ts')));
  assert.ok(existsSync(join(hostDir, 'src/lib/linggo-server/addons/tool-loopback.ts')));

  const diffRes = await runCli(['diff', '--target', hostDir], {
    LINGGO_REGISTRY_TOKEN: token,
  });
  assert.equal(diffRes.status, 0, diffRes.stderr);
  assert.match(diffRes.stdout, /无差异/);

  // 准备干净的最小生产 adapter 与路由，验证 verify --profile production
  mkdirSync(join(hostDir, 'src/lib/linggo-adapter'), { recursive: true });
  mkdirSync(join(hostDir, 'src/app/api/linggo'), { recursive: true });
  writeFileSync(
    join(hostDir, 'src/lib/linggo-adapter/store.ts'),
    'export const myStore = { ok: true };\n',
    'utf8'
  );
  writeFileSync(
    join(hostDir, 'src/app/api/linggo/route.ts'),
    'export async function POST() { return new Response("ok"); }\n',
    'utf8'
  );

  const verifyRes = await runCli(['verify', '--target', hostDir, '--profile', 'production'], {
    LINGGO_REGISTRY_TOKEN: token,
  });
  assert.equal(verifyRes.status, 0, verifyRes.stderr);
  assert.match(verifyRes.stdout, /校验通过/);

  // 3. push-back 在远程模式下应被拒绝
  const pushBackRes = await runCli(
    ['push-back', '--target', hostDir, '--registry', server.baseUrl],
    { LINGGO_REGISTRY_TOKEN: token }
  );
  assert.notEqual(pushBackRes.status, 0);
  assert.match(pushBackRes.stderr, /push-back.*本地 LingGo Git 仓库|不支持远程/);

  // 4. 篡改远端文件 content 后触发 SHA-256 校验失败并清理
  const serverItemPath = join(distDir, 'items/server.json');
  const originalServerJson = readFileSync(serverItemPath, 'utf8');
  try {
    const parsed = JSON.parse(originalServerJson);
    parsed.files[0].content = `${parsed.files[0].content}\n// tampered`;
    writeFileSync(serverItemPath, JSON.stringify(parsed, null, 2), 'utf8');

    const tamperRes = await runCli(
      ['add', 'server', '--target', tamperHostDir, '--registry', server.baseUrl],
      { LINGGO_REGISTRY_TOKEN: token }
    );
    assert.notEqual(tamperRes.status, 0);
    assert.match(tamperRes.stderr, /SHA-256/);
  } finally {
    writeFileSync(serverItemPath, originalServerJson, 'utf8');
  }
});

test('MCP stdio 远程静态 Registry E2E（list / get_item / add_items 二进制 PNG 一致性）', async (t) => {
  const distDir = mkdtempSync(join(tmpdir(), 'linggo-mcp-remote-dist-'));
  const hostDir = mkdtempSync(join(tmpdir(), 'linggo-mcp-remote-host-'));
  const token = 'secret-test-token';
  const server = await startStaticRegistryServer(distDir, token);

  t.after(async () => {
    await server.close();
    rmSync(distDir, { recursive: true, force: true });
    rmSync(hostDir, { recursive: true, force: true });
  });

  buildRegistryDist({ repoRoot, outDir: distDir });

  const { replies } = await runMcpSession(
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'linggo_list_items', arguments: {} },
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'linggo_get_item', arguments: { itemId: 'server' } },
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'linggo_get_item',
          arguments: { itemId: 'server', includeSource: true },
        },
      },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'linggo_add_items',
          arguments: { targetDir: hostDir, items: ['ui-tokens'] },
        },
      },
    ],
    {
      LINGGO_REGISTRY: server.baseUrl,
      LINGGO_REGISTRY_TOKEN: token,
    }
  );

  assert.equal(replies.length, 5);
  assert.equal(replies[0].result.serverInfo.name, 'linggo-mcp');

  const listPayload = JSON.parse(replies[1].result.content[0].text);
  assert.equal(replies[1].result.isError, false);
  assert.equal(listPayload.total, 23);

  const getMetaPayload = JSON.parse(replies[2].result.content[0].text);
  assert.equal(replies[2].result.isError, false, replies[2].result.content[0].text);
  assert.equal(getMetaPayload.id, 'server');
  assert.ok(getMetaPayload.files.length > 0);
  assert.equal(getMetaPayload.sources, undefined);

  const getSourcePayload = JSON.parse(replies[3].result.content[0].text);
  assert.equal(replies[3].result.isError, false);
  assert.ok(Array.isArray(getSourcePayload.sources) && getSourcePayload.sources.length > 0);

  const addPayload = JSON.parse(replies[4].result.content[0].text);
  assert.equal(replies[4].result.isError, false, replies[4].result.content[0].text);
  assert.ok(addPayload.written.includes('public/images/common/logo-mark.png'));

  const copiedPng = join(hostDir, 'public/images/common/logo-mark.png');
  assert.ok(existsSync(copiedPng));
  assert.equal(sha256File(copiedPng), sha256File(join(repoRoot, 'ui/assets/logo-mark.png')));
});
