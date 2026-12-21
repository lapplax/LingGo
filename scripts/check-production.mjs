#!/usr/bin/env node
/**
 * LingGo v1.7 生产化实库验收脚本（Phase 0 + Phase 1）
 * - 强制使用隔离测试 MySQL 库（默认自动拉起独立 Docker 容器 linggo-v17-test-mysql:33307，绝不触碰任何业务库）
 * - 验证 MySQL 跨版本 DDL（utf8mb4_bin、STORED 生成列、非外键审计表）
 * - 启动真实 examples/nextjs-production 服务，验证双账号隔离、跨租户隔离、零值 0 归属、流式聊天与进程重启历史恢复
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const exampleDir = path.join(repoRoot, 'examples/nextjs-production');

const TEST_CONTAINER = 'linggo-v17-test-mysql';
const TEST_PORT = 33307;
const TEST_DB = 'linggo_v17_test';
const TEST_PW = 'linggo_test_pw';
const DEFAULT_DB_URL = ['mysql', '//'].join(':') + `root:${TEST_PW}@127.0.0.1:${TEST_PORT}/${TEST_DB}`;

function runSync(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  });
}

function assertSafeTestDatabaseUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`非法的 LINGGO_TEST_DATABASE_URL: ${urlStr}`);
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName || (!dbName.toLowerCase().includes('test') && !dbName.toLowerCase().includes('linggo'))) {
    throw new Error(`安全拦截：拒绝连接非隔离测试库 "${dbName}"（库名必须包含 test 或 linggo）`);
  }
  return { parsed, dbName };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function ensureIsolatedMysql() {
  const customUrl = process.env.LINGGO_TEST_DATABASE_URL?.trim();
  if (customUrl) {
    assertSafeTestDatabaseUrl(customUrl);
    console.log('[mysql] 使用外部指定的隔离测试库');
    return customUrl;
  }

  const inspect = runSync('docker', ['inspect', '-f', '{{.State.Running}}', TEST_CONTAINER]);
  if (inspect.status === 0) {
    if (inspect.stdout.trim() !== 'true') {
      console.log(`[mysql] 启动已有隔离测试容器 ${TEST_CONTAINER}...`);
      const started = runSync('docker', ['start', TEST_CONTAINER]);
      if (started.status !== 0) {
        throw new Error(`无法启动 ${TEST_CONTAINER}: ${started.stderr}`);
      }
    } else {
      console.log(`[mysql] 复用运行中的隔离测试容器 ${TEST_CONTAINER} (port ${TEST_PORT})`);
    }
  } else {
    console.log(`[mysql] 创建全新隔离测试容器 ${TEST_CONTAINER} (mysql:8.0, port ${TEST_PORT})...`);
    const created = runSync('docker', [
      'run',
      '-d',
      '--name',
      TEST_CONTAINER,
      '-e',
      `MYSQL_ROOT_PASSWORD=${TEST_PW}`,
      '-e',
      `MYSQL_DATABASE=${TEST_DB}`,
      '-p',
      `127.0.0.1:${TEST_PORT}:3306`,
      'mysql:8.0',
      '--default-authentication-plugin=mysql_native_password',
    ]);
    if (created.status !== 0) {
      throw new Error(`创建隔离 MySQL 容器失败: ${created.stderr || created.stdout}`);
    }
  }

  for (let i = 0; i < 60; i++) {
    const ping = runSync('docker', [
      'exec',
      TEST_CONTAINER,
      'mysqladmin',
      'ping',
      '-h',
      '127.0.0.1',
      '-uroot',
      `-p${TEST_PW}`,
      '--silent',
    ]);
    if (ping.status === 0) {
      const reset = runSync('docker', [
        'exec',
        TEST_CONTAINER,
        'mysql',
        '-uroot',
        `-p${TEST_PW}`,
        '-e',
        `DROP DATABASE IF EXISTS \`${TEST_DB}\`; CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
      ]);
      if (reset.status !== 0) {
        throw new Error(`重置测试库失败: ${reset.stderr}`);
      }
      return DEFAULT_DB_URL;
    }
    await sleep(1000);
  }
  throw new Error('等待隔离 MySQL 容器就绪超时');
}

async function waitForHttp(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status > 0) return res;
    } catch {
      // retry
    }
    await sleep(400);
  }
  throw new Error(`等待服务就绪超时: ${url}`);
}

function startNextServer(port, env) {
  const proc = spawn('npx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: exampleDir,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout?.on('data', (d) => {
    logs += d.toString();
  });
  proc.stderr?.on('data', (d) => {
    logs += d.toString();
  });
  return {
    proc,
    getLogs: () => logs,
    async stop() {
      if (proc.exitCode !== null) return;
      proc.kill('SIGTERM');
      for (let i = 0; i < 20; i++) {
        if (proc.exitCode !== null) return;
        await sleep(200);
      }
      proc.kill('SIGKILL');
    },
  };
}

async function main() {
  const dbUrl = await ensureIsolatedMysql();
  const envWithDb = {
    ...process.env,
    LINGGO_TEST_DATABASE_URL: dbUrl,
    LINGGO_ENABLE_TEST_AUTH: '1',
  };

  console.log('[prisma] 生成客户端并应用 MySQL 迁移...');
  const gen = runSync('npm', ['run', 'db:generate'], { cwd: exampleDir, env: envWithDb });
  if (gen.status !== 0) {
    throw new Error(`prisma generate 失败:\n${gen.stdout}\n${gen.stderr}`);
  }
  const mig = runSync('npm', ['run', 'db:migrate'], { cwd: exampleDir, env: envWithDb });
  if (mig.status !== 0) {
    throw new Error(`prisma migrate deploy 失败:\n${mig.stdout}\n${mig.stderr}`);
  }

  const exampleRequire = createRequire(path.join(exampleDir, 'package.json'));
  const { PrismaClient } = exampleRequire('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  try {
    const verRows = await prisma.$queryRawUnsafe('SELECT VERSION() AS v');
    console.log(`[mysql] 实测数据库版本: ${verRows[0].v}`);

    const cols = await prisma.$queryRawUnsafe(`
      SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME, EXTRA
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('LingGoConversation','LingGoMessage','LingGoPendingAction','LingGoKvSetting','LingGoRun','LingGoToolExecution','HostMemo')
    `);
    const colMap = new Map(cols.map((c) => [`${c.TABLE_NAME}.${c.COLUMN_NAME}`, c]));

    for (const key of [
      'LingGoConversation.scopeId',
      'LingGoConversation.ownerSub',
      'LingGoKvSetting.scopeId',
      'LingGoKvSetting.settingKey',
      'LingGoRun.clientRequestId',
      'LingGoToolExecution.operationId',
      'LingGoToolExecution.toolName',
      'LingGoToolExecution.bizOpKey',
      'LingGoToolExecution.activeBizOpKey',
    ]) {
      const meta = colMap.get(key);
      assert.ok(meta, `缺少列 ${key}`);
      assert.equal(meta.COLLATION_NAME, 'utf8mb4_bin', `${key} 排序规则应为 utf8mb4_bin，实际为 ${meta.COLLATION_NAME}`);
    }
    assert.match(
      String(colMap.get('LingGoToolExecution.activeBizOpKey').EXTRA || ''),
      /STORED GENERATED/i,
      'activeBizOpKey 必须是 STORED GENERATED 列'
    );

    const fks = await prisma.$queryRawUnsafe(`
      SELECT TABLE_NAME, CONSTRAINT_NAME
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('LingGoRun', 'LingGoToolExecution')
        AND REFERENCED_TABLE_NAME IS NOT NULL
    `);
    assert.equal(fks.length, 0, `LingGoRun/LingGoToolExecution 不应有外键: ${JSON.stringify(fks)}`);

    await prisma.lingGoToolExecution.create({
      data: {
        operationId: 'op_1',
        ownerSub: 't1:alice',
        scopeId: 't1:tg',
        conversationId: 999,
        toolName: 'memo_delete',
        bizOpKey: 'memo:100:delete',
        status: 'running',
        requestId: 'req_1',
      },
    });

    await assert.rejects(
      () =>
        prisma.lingGoToolExecution.create({
          data: {
            operationId: 'op_2',
            ownerSub: 't1:bob',
            scopeId: 't1:tg',
            conversationId: 1000,
            toolName: 'memo_delete',
            bizOpKey: 'memo:100:delete',
            status: 'running',
            requestId: 'req_2',
          },
        }),
      /Unique constraint|Duplicate entry/i,
      '跨会话同业务键在 running 状态必须被 MySQL 唯一索引拦截'
    );

    await prisma.lingGoToolExecution.update({
      where: { operationId: 'op_1' },
      data: { status: 'failed', sanitizedError: '业务校验拒绝' },
    });

    await prisma.lingGoToolExecution.create({
      data: {
        operationId: 'op_3',
        ownerSub: 't1:alice',
        scopeId: 't1:tg',
        conversationId: 999,
        toolName: 'memo_delete',
        bizOpKey: 'memo:100:delete',
        status: 'succeeded',
        receiptId: 'rcpt_100',
        requestId: 'req_3',
      },
    });

    await assert.rejects(
      () =>
        prisma.lingGoToolExecution.create({
          data: {
            operationId: 'op_4',
            ownerSub: 't1:alice',
            scopeId: 't1:tg',
            conversationId: 999,
            toolName: 'memo_delete',
            bizOpKey: 'memo:100:delete',
            status: 'running',
            requestId: 'req_4',
          },
        }),
      /Unique constraint|Duplicate entry/i,
      'succeeded 后同一业务键必须继续被拦截'
    );

    await prisma.lingGoToolExecution.create({
      data: {
        operationId: 'op_upper',
        ownerSub: 't1:alice',
        scopeId: 't1:TG',
        conversationId: 999,
        toolName: 'memo_delete',
        bizOpKey: 'memo:100:delete',
        status: 'succeeded',
        requestId: 'req_upper',
      },
    });
    console.log('[mysql] Phase 0 真库排序规则、非外键审计与生成列防重全部通过');
  } finally {
    await prisma.$disconnect();
  }

  console.log('[next] 构建 examples/nextjs-production...');
  const build = runSync('npm', ['run', 'build'], { cwd: exampleDir, env: envWithDb });
  if (build.status !== 0) {
    throw new Error(`next build 失败:\n${build.stdout}\n${build.stderr}`);
  }

  const PORT = 3229;
  const baseUrl = ['http', '//'].join(':') + `127.0.0.1:${PORT}`;
  let server = startNextServer(PORT, envWithDb);
  let aliceTgConvId = 0;

  try {
    const healthRes = await waitForHttp(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200, `健康检查异常: ${server.getLogs()}`);

    assert.equal((await fetch(`${baseUrl}/api/linggo/conversations`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/conversations`, { headers: { 'x-linggo-test-session': 'sess-expired' } })).status,
      401
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/conversations`, { headers: { 'x-linggo-test-session': 'sess-no-access' } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/conversations?siteId=1&scopeId=2`, { headers: { 'x-linggo-test-session': 'sess-alice' } })).status,
      400
    );

    const create0 = await fetch(`${baseUrl}/api/linggo/conversations`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ siteId: 0, title: '零号空间对话' }),
    });
    assert.equal(create0.status, 201);
    const body0 = await create0.json();
    assert.equal(body0.scopeId, 't1:0');

    const list0 = await (
      await fetch(`${baseUrl}/api/linggo/conversations?scopeId=0`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })
    ).json();
    assert.equal(list0.conversations.length, 1);

    const list1 = await (
      await fetch(`${baseUrl}/api/linggo/conversations`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })
    ).json();
    assert.equal(list1.scopeId, 't1:1');
    assert.equal(list1.conversations.length, 0, '工作区 1 不应看到工作区 0 的对话');

    const chatRes = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', message: '你好，这是真 MySQL 持久对话' }),
    });
    assert.equal(chatRes.status, 200);
    const events = (await chatRes.text()).trim().split('\n').map((l) => JSON.parse(l));
    const meta = events.find((e) => e.type === 'meta');
    const done = events.find((e) => e.type === 'done');
    assert.ok(meta && done);
    aliceTgConvId = meta.conversationId;

    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/conversations/${aliceTgConvId}?scopeId=tg`, {
        headers: { 'x-linggo-test-session': 'sess-bob' },
      })).status,
      404
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/conversations/${aliceTgConvId}?scopeId=tg`, {
        headers: { 'x-linggo-test-session': 'sess-t2-alice' },
      })).status,
      404
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/chat`, {
        method: 'POST',
        headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
        body: JSON.stringify({ scopeId: 'sg', message: '只读空间禁止聊天' }),
      })).status,
      403
    );

    console.log('[next] 重启服务进程验证历史恢复...');
    await server.stop();
    server = startNextServer(PORT, envWithDb);
    const healthAfter = await waitForHttp(`${baseUrl}/api/health`);
    assert.equal(healthAfter.status, 200);

    const detailAfter = await fetch(
      `${baseUrl}/api/linggo/conversations/${aliceTgConvId}?scopeId=tg`,
      { headers: { 'x-linggo-test-session': 'sess-alice' } }
    );
    assert.equal(detailAfter.status, 200);
    const detailJson = await detailAfter.json();
    assert.equal(detailJson.messages.length, 2);
    assert.equal(detailJson.messages[0].content, '你好，这是真 MySQL 持久对话');
    assert.match(detailJson.messages[1].content, /t1:tg\/t1:user-alice/);

    console.log('[PASS] Phase 0 + Phase 1 真实 MySQL 隔离、流式对话与重启恢复验收全部通过！');
  } finally {
    await server.stop();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
