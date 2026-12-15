// M0.6: Legacy consumer upgrade & rollback verification in an isolated disposable project.
// Proves:
// 1. Existing legacy consumer (with custom auth + custom business tool) builds on old core/UI.
// 2. Default install.mjs refuses silent overwrite.
// 3. Explicit --upgrade-core updates ONLY linggo-core & components/linggo, creates backup,
//    and preserves adapter/API/auth files byte-for-byte.
// 4. Upgraded consumer passes typecheck, Next build, custom auth (401/200), and custom tool execution.
// 5. Rollback from backup restores legacy core/UI and passes typecheck & build cleanly.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const kit = fileURLToPath(new URL('../', import.meta.url));
const project = mkdtempSync(join(tmpdir(), 'linggo-upgrade-m06-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runNpm(...args) {
  execFileSync(npm, args, {
    cwd: project,
    stdio: 'inherit',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
}

function copyFromKit(from, to) {
  const target = join(project, to);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(kit, from), target, { recursive: true });
}

function hashTree(relDirs) {
  const map = {};
  for (const rel of relDirs) {
    const abs = join(project, rel);
    if (!existsSync(abs)) continue;
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else {
          const key = full.slice(project.length + 1).replaceAll('\\', '/');
          map[key] = createHash('sha256').update(readFileSync(full)).digest('hex');
        }
      }
    };
    const stat = readdirSync(dirname(abs), { withFileTypes: true }).find(
      (e) => join(dirname(abs), e.name) === abs
    );
    if (stat?.isDirectory()) {
      walk(abs);
    } else {
      map[rel] = createHash('sha256').update(readFileSync(abs)).digest('hex');
    }
  }
  return map;
}

function extractLegacyCoreFromTag(tagName) {
  const legacyStage = mkdtempSync(join(tmpdir(), 'linggo-legacy-ref-'));
  try {
    const commit = execFileSync('git', ['-C', kit, 'rev-parse', '--verify', `${tagName}^{commit}`], {
      encoding: 'utf8',
    }).trim();
    const tar = execFileSync('git', ['-C', kit, 'archive', '--format=tar', commit, 'src/lib/linggo-core', 'src/components/linggo']);
    execFileSync('tar', ['-xf', '-', '-C', legacyStage], { input: tar });
    return { legacyStage, commit };
  } catch (err) {
    rmSync(legacyStage, { recursive: true, force: true });
    throw err;
  }
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function verifyUpgradedRuntimeWithCustomAuthAndTool() {
  const calls = [];
  const model = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push(JSON.parse(body));
    const step = calls.length;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const emit = (type, fields) => res.write('data: ' + JSON.stringify({ type, ...fields }) + '\n\n');
    const response = { id: 'resp_m06_' + step, status: 'completed', model: 'm06-test' };
    emit('response.created', { response });
    const output =
      step === 1
        ? [
            {
              id: 'fc_m06_1',
              call_id: 'call_m06_1',
              type: 'function_call',
              name: 'legacy_order_lookup',
              arguments: '{"orderNo":"ORD-2026-001"}',
            },
          ]
        : [
            {
              id: 'msg_m06_1',
              type: 'message',
              role: 'assistant',
              content: [{ type: 'output_text', text: 'order_verified', annotations: [] }],
            },
          ];
    output.forEach((item, output_index) => {
      emit('response.output_item.added', {
        output_index,
        item: item.type === 'message' ? { ...item, content: [] } : { ...item, arguments: '' },
      });
      if (item.type === 'message') {
        emit('response.output_text.delta', { output_index, content_index: 0, delta: 'order_verified' });
      }
      emit('response.output_item.done', { output_index, item });
    });
    emit('response.completed', {
      response: { ...response, output, usage: { input_tokens: 12, output_tokens: 4, total_tokens: 16 } },
    });
    res.end();
  });

  const mockPort = await listen(model);
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));

  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
    {
      cwd: project,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        AI_API_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
        AI_MODEL: 'm06-test',
        AI_API_KEY: randomUUID(),
        AI_VISION_ENABLED: 'false',
      },
      stdio: 'inherit',
    }
  );

  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; ; i++) {
      assert.equal(server.exitCode, null, 'Next server exited prematurely');
      try {
        const home = await fetch(base, { signal: AbortSignal.timeout(5000) });
        if (home.status === 200) break;
      } catch (err) {
        if (i >= 100 || err.cause?.code !== 'ECONNREFUSED') throw err;
        await delay(100);
      }
    }

    // 1) Custom auth guard in consumer API route MUST remain intact (unauthenticated -> 401)
    const unauth = await fetch(`${base}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'check order' }),
    });
    assert.equal(unauth.status, 401, '升级后业务自定义鉴权应继续拦截未授权请求');

    // 2) Authenticated request executes custom legacy business tool exactly once
    const authed = await fetch(`${base}/api/linggo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-consumer-auth': 'legacy-secret-token',
      },
      body: JSON.stringify({ message: 'check order ORD-2026-001' }),
    });
    assert.equal(authed.status, 200);
    const raw = await authed.text();
    const evts = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const toolEvt = evts.find((e) => e.type === 'tool_result')?.event;
    assert.equal(toolEvt?.toolName, 'legacy_order_lookup');
    assert.equal(toolEvt?.status, 'completed');
    assert.equal(evts.at(-1)?.type, 'done');
    assert.equal(calls.length, 2, '升级后模型应仅执行一次业务工具调用并闭合');
  } finally {
    model.closeAllConnections();
    model.close();
    if (server.exitCode === null && !server.signalCode) {
      server.kill('SIGTERM');
      const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
      await once(server, 'exit');
      clearTimeout(timer);
    }
  }
}

let legacyStage = null;
try {
  // 1) Assemble a realistic legacy consumer project based on v1.1.0-rc.1 + custom adapter & auth
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', 'postcss.config.mjs', 'src']) {
    copyFromKit('examples/nextjs/' + file, file);
  }
  runNpm('ci', '--no-audit', '--no-fund');

  const extracted = extractLegacyCoreFromTag('v1.1.0-rc.1');
  legacyStage = extracted.legacyStage;
  cpSync(join(legacyStage, 'src/lib/linggo-core'), join(project, 'src/lib/linggo-core'), { recursive: true });
  cpSync(join(legacyStage, 'src/components/linggo'), join(project, 'src/components/linggo'), { recursive: true });
  copyFromKit('templates/adapter', 'src/lib/linggo-adapter');
  copyFromKit('templates/api/linggo', 'src/app/api/linggo');
  copyFromKit('templates/app/LingGoMount.tsx', 'src/components/LingGoMount.tsx');

  // Inject custom business tool in src/lib/linggo-adapter/tools.ts
  const toolsPath = join(project, 'src/lib/linggo-adapter/tools.ts');
  const originalTools = readFileSync(toolsPath, 'utf8');
  const customToolSnippet = `  {
    name: 'legacy_order_lookup',
    title: '查询旧版接入方业务订单',
    description: '模拟外部已接入项目的自定义只读业务工具',
    risk: 'read',
    schema: {
      type: 'function',
      name: 'legacy_order_lookup',
      description: '查询业务订单',
      parameters: {
        type: 'object',
        properties: { orderNo: { type: 'string' } },
        required: ['orderNo'],
      },
    },
    execute: async (args) => ({
      ok: true,
      summary: '已查询自定义业务订单',
      outputText: JSON.stringify({ ok: true, orderNo: String(args.orderNo || ''), status: 'paid' }),
    }),
  },
];`;
  assert.ok(originalTools.includes('];'), 'tools.ts 应包含工具数组结尾');
  writeFileSync(toolsPath, originalTools.replace(/\];\s*$/m, customToolSnippet));

  // Inject custom auth header check in src/app/api/linggo/chat/route.ts
  const chatRoutePath = join(project, 'src/app/api/linggo/chat/route.ts');
  const originalChatRoute = readFileSync(chatRoutePath, 'utf8');
  const authGuard = `export async function POST(req: Request) {\n  if (req.headers.get('x-consumer-auth') !== 'legacy-secret-token') {\n    return Response.json({ ok: false, message: 'Unauthorized legacy consumer' }, { status: 401 });\n  }\n`;
  assert.ok(originalChatRoute.includes('export async function POST(req: Request) {'));
  writeFileSync(
    chatRoutePath,
    originalChatRoute.replace('export async function POST(req: Request) {', authGuard)
  );

  // Verify legacy baseline compiles before upgrade
  runNpm('run', 'typecheck');
  runNpm('run', 'build');

  const consumerOwnedBefore = hashTree([
    'src/lib/linggo-adapter',
    'src/app/api/linggo',
    'src/components/LingGoMount.tsx',
  ]);

  // 2) Verify default install.mjs refuses silent overwrite
  let refusedSilentOverwrite = false;
  try {
    execFileSync(process.execPath, [join(kit, 'scripts/install.mjs'), project, '--core-only'], {
      stdio: 'pipe',
    });
  } catch {
    refusedSilentOverwrite = true;
  }
  assert.equal(refusedSilentOverwrite, true, '默认安装模式必须拒绝静默覆盖已有文件');

  // 3) Upgrade core & UI explicitly with --upgrade-core
  execFileSync(process.execPath, [join(kit, 'scripts/install.mjs'), project, '--upgrade-core'], {
    stdio: 'inherit',
  });

  // Confirm consumer-owned adapter, API routes, and auth logic are byte-for-byte untouched
  const consumerOwnedAfter = hashTree([
    'src/lib/linggo-adapter',
    'src/app/api/linggo',
    'src/components/LingGoMount.tsx',
  ]);
  assert.deepEqual(
    consumerOwnedAfter,
    consumerOwnedBefore,
    '升级不得修改或覆盖接入方的适配器、API 路由和鉴权文件'
  );

  // 4) Verify upgraded project passes typecheck, Next build, custom auth & custom business tool
  runNpm('run', 'typecheck');
  runNpm('run', 'build');
  await verifyUpgradedRuntimeWithCustomAuthAndTool();

  // 5) Rollback drill from .linggo-backup/<timestamp>
  const backupRoot = join(project, '.linggo-backup');
  const backupDirs = readdirSync(backupRoot).sort();
  assert.ok(backupDirs.length >= 1, '升级必须生成旧版备份目录以支持回退');
  const backupDir = join(backupRoot, backupDirs.at(-1));
  rmSync(join(project, 'src/lib/linggo-core'), { recursive: true, force: true });
  rmSync(join(project, 'src/components/linggo'), { recursive: true, force: true });
  cpSync(join(backupDir, 'src/lib/linggo-core'), join(project, 'src/lib/linggo-core'), { recursive: true });
  cpSync(join(backupDir, 'src/components/linggo'), join(project, 'src/components/linggo'), { recursive: true });

  const consumerOwnedAfterRollback = hashTree([
    'src/lib/linggo-adapter',
    'src/app/api/linggo',
    'src/components/LingGoMount.tsx',
  ]);
  assert.deepEqual(consumerOwnedAfterRollback, consumerOwnedBefore);

  runNpm('run', 'typecheck');
  runNpm('run', 'build');
  console.log('PASS M0.6 legacy upgrade, custom auth/tool preservation, and rollback drill');
} finally {
  if (legacyStage) rmSync(legacyStage, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
