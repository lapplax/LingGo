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

    // ==================== Phase 2: 并发锁、请求去重、停止、重连回放、撤回、删除 ====================
    console.log('[e2e] Phase 2: 20 并发 /chat 抢占锁 + clientRequestId 幂等去重...');
    const p2ConvRes = await fetch(`${baseUrl}/api/linggo/conversations`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', title: '并发与去重测试' }),
    });
    assert.equal(p2ConvRes.status, 201);
    const p2ConvId = (await p2ConvRes.json()).conversation.id;

    // 20 并发向同一会话发送慢流消息：只能有 1 个成功（200），其余 19 个 409
    const chatRace = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        fetch(`${baseUrl}/api/linggo/chat`, {
          method: 'POST',
          headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
          body: JSON.stringify({
            scopeId: 'tg',
            conversationId: p2ConvId,
            clientRequestId: `race-req-${idx}`,
            message: `[slow:450] 并发请求 #${idx}`,
          }),
        }).then(async (r) => ({ status: r.status, text: await r.text() }))
      )
    );
    const chat200 = chatRace.filter((r) => r.status === 200);
    const chat409 = chatRace.filter((r) => r.status === 409);
    assert.equal(chat200.length, 1, `20 并发 /chat 必须只有 1 个 200，实际 ${chat200.length}`);
    assert.equal(chat409.length, 19, `20 并发 /chat 必须有 19 个 409，实际 ${chat409.length}`);

    // clientRequestId 幂等去重 + 指纹冲突 409
    const idemReqId = 'idem-req-001';
    const idem1 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: p2ConvId,
        clientRequestId: idemReqId,
        message: '幂等消息内容',
      }),
    });
    assert.equal(idem1.status, 200);
    const idem1Events = (await idem1.text()).trim().split('\n').map((l) => JSON.parse(l));
    const idem1Meta = idem1Events.find((e) => e.type === 'meta');
    assert.ok(idem1Meta?.runId);

    const idem2 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: p2ConvId,
        clientRequestId: idemReqId,
        message: '幂等消息内容',
      }),
    });
    assert.equal(idem2.status, 200);
    const idem2Events = (await idem2.text()).trim().split('\n').map((l) => JSON.parse(l));
    const idem2Meta = idem2Events.find((e) => e.type === 'meta');
    assert.equal(idem2Meta?.runId, idem1Meta.runId, '相同 clientRequestId 应返回同一 runId');

    const idemConflict = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: p2ConvId,
        clientRequestId: idemReqId,
        message: '被篡改的不同内容',
      }),
    });
    assert.equal(idemConflict.status, 409, '同 clientRequestId 不同内容必须返回 409');

    // R04 /stream 断线重连回放 + R05 /stop 停止
    console.log('[e2e] Phase 2: /stream 回放与 /stop 停止...');
    const slowPromise = fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: p2ConvId,
        clientRequestId: 'slow-stop-req',
        message: '[slow:2500] 长时间运行测试',
      }),
    });
    await sleep(180);
    const streamRes = await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}/stream?scopeId=tg`, {
      headers: { 'x-linggo-test-session': 'sess-alice' },
    });
    assert.equal(streamRes.status, 200, '运行中重连 /stream 应返回 200 流');
    const stopRes = await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}/stop?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice' },
    });
    assert.equal(stopRes.status, 200);
    await Promise.all([slowPromise.then((r) => r.text()), streamRes.text()]);
    await sleep(100);
    const detailAfterStop = await (
      await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}?scopeId=tg`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })
    ).json();
    assert.equal(detailAfterStop.conversation.isRunning, false, '停止后会话活跃锁必须释放');
    const streamIdle = await fetch(`${baseUrl}/api/linggo/conversations/${body0.conversation.id}?scopeId=0`.replace('?scopeId=0', '/stream?scopeId=0'), {
      headers: { 'x-linggo-test-session': 'sess-alice' },
    });
    assert.equal(streamIdle.status, 204, '无运行任务的空闲会话连 /stream 应返回 204');

    // ==================== Phase 3: 备忘全链路、20 并发确认、跨会话 bizOpKey、failed vs interrupted ====================
    console.log('[e2e] Phase 3: 备忘创建 -> 删除确认卡 -> 取消 -> 再删 -> 20 并发确认 + 跨会话防重...');
    const memoChat1 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        clientRequestId: 'memo-create-1',
        message: '[memo:create:季度复盘|key=memo-q4-2026]',
      }),
    });
    assert.equal(memoChat1.status, 200);
    const memoChat1Events = (await memoChat1.text()).trim().split('\n').map((l) => JSON.parse(l));
    const memoConvId = memoChat1Events.find((e) => e.type === 'meta').conversationId;
    const memoDoneText = memoChat1Events.find((e) => e.type === 'done')?.assistantMessage?.content || '';
    const memoIdMatch = memoDoneText.match(/#(\d+)/);
    assert.ok(memoIdMatch, `应返回已创建的备忘 ID，实际文本: ${memoDoneText}`);
    const memoId = Number(memoIdMatch[1]);

    // 同一 bizOpKey 再次创建应被防重拦截（不新增第二条 HostMemo）
    const memoDupChat = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: memoConvId,
        clientRequestId: 'memo-create-dup',
        message: '[memo:create:季度复盘|key=memo-q4-2026]',
      }),
    });
    assert.equal(memoDupChat.status, 200);
    const memoDupText = (await memoDupChat.text());
    assert.match(memoDupText, /重复|失败|相同业务操作/);

    // 发起删除备忘 -> 生成待确认卡 -> 先取消
    const delChat1 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: memoConvId,
        clientRequestId: 'memo-del-1',
        message: `[memo:delete:${memoId}]`,
      }),
    });
    assert.equal(delChat1.status, 200);
    const delChat1Events = (await delChat1.text()).trim().split('\n').map((l) => JSON.parse(l));
    const pendingCard1 = delChat1Events.find((e) => e.type === 'pending_action')?.action;
    assert.ok(pendingCard1?.id, '删除破坏性工具必须先生成待确认卡');

    const cancelRes = await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: pendingCard1.id, action: 'cancel' }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal((await cancelRes.json()).action.status, 'cancelled');

    // 过期确认卡与版本过期确认卡均应返回 409
    const delExpired = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: memoConvId,
        clientRequestId: 'memo-del-exp',
        message: `[memo:delete:${memoId}|expired=1]`,
      }),
    });
    const expCardId = (await delExpired.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action')?.action?.id;
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
        method: 'POST',
        headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
        body: JSON.stringify({ actionId: expCardId, action: 'confirm' }),
      })).status,
      409,
      '过期确认卡必须拒绝执行'
    );

    const delStaleVer = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: memoConvId,
        clientRequestId: 'memo-del-stale-ver',
        message: `[memo:delete:${memoId}|ver=999]`,
      }),
    });
    const staleCardId = (await delStaleVer.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action')?.action?.id;
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
        method: 'POST',
        headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
        body: JSON.stringify({ actionId: staleCardId, action: 'confirm' }),
      })).status,
      409,
      '目标版本不匹配的确认卡必须返回 409'
    );

    // 再次发起有效删除确认卡：Bob 与 Tenant2 尝试确认均被拦截，然后 Alice 20 并发确认只有 1 次成功
    const delChat2 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({
        scopeId: 'tg',
        conversationId: memoConvId,
        clientRequestId: 'memo-del-2',
        message: `[memo:delete:${memoId}]`,
      }),
    });
    const pendingCard2 = (await delChat2.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action')?.action;
    assert.ok(pendingCard2?.id);

    // Bob & Tenant2 越权确认拦截
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
        method: 'POST',
        headers: { 'x-linggo-test-session': 'sess-bob', 'content-type': 'application/json' },
        body: JSON.stringify({ actionId: pendingCard2.id, action: 'confirm' }),
      })).status,
      404
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
        method: 'POST',
        headers: { 'x-linggo-test-session': 'sess-t2-alice', 'content-type': 'application/json' },
        body: JSON.stringify({ actionId: pendingCard2.id, action: 'confirm' }),
      })).status,
      404
    );

    // 20 并发确认：必须恰好 1 个 200，19 个 409
    const confirmRace = await Promise.all(
      Array.from({ length: 20 }, () =>
        fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
          method: 'POST',
          headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
          body: JSON.stringify({ actionId: pendingCard2.id, action: 'confirm' }),
        }).then(async (r) => ({ status: r.status, body: await r.json() }))
      )
    );
    const confirm200 = confirmRace.filter((r) => r.status === 200);
    const confirm409 = confirmRace.filter((r) => r.status === 409);
    assert.equal(confirm200.length, 1, `20 并发 /confirm 必须恰好 1 个 200，实际 ${confirm200.length}`);
    assert.equal(confirm409.length, 19, `20 并发 /confirm 必须恰好 19 个 409，实际 ${confirm409.length}`);
    assert.equal(confirm200[0].body.action.status, 'confirmed');

    // failed 重试放行 vs interrupted 永久阻断（验证 activeBizOpKey MySQL STORED 生成列语义）
    console.log('[e2e] Phase 3: 验证 failed 可重试 vs interrupted 阻断重试...');
    const flaky1 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', clientRequestId: 'flaky-1', message: '[tool:flaky:order-42]' }),
    });
    const flakyCard1 = (await flaky1.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action').action.id;
    const flakyConfirm1 = await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: flakyCard1, action: 'confirm' }),
    });
    assert.equal(flakyConfirm1.status, 422);
    assert.equal((await flakyConfirm1.json()).action.status, 'failed');

    // 明确 failed 后，新会话用相同 bizKey 再次确认必须成功
    const flaky2 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', clientRequestId: 'flaky-2', message: '[tool:flaky:order-42]' }),
    });
    const flakyCard2 = (await flaky2.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action').action.id;
    const flakyConfirm2 = await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: flakyCard2, action: 'confirm' }),
    });
    assert.equal(flakyConfirm2.status, 200);
    assert.equal((await flakyConfirm2.json()).action.status, 'confirmed', 'failed 明确未生效后重试必须成功');

    // interrupted 状态未知，新会话用相同 bizKey 再次确认必须被 409 阻断
    const to1 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', clientRequestId: 'timeout-1', message: '[tool:timeout:pay-99]' }),
    });
    const toCard1 = (await to1.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action').action.id;
    const toConfirm1 = await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: toCard1, action: 'confirm' }),
    });
    assert.equal(toConfirm1.status, 502);
    assert.equal((await toConfirm1.json()).action.status, 'interrupted');

    const to2 = await fetch(`${baseUrl}/api/linggo/chat`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', clientRequestId: 'timeout-2', message: '[tool:timeout:pay-99]' }),
    });
    const toCard2 = (await to2.text()).trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'pending_action').action.id;
    const toConfirm2 = await fetch(`${baseUrl}/api/linggo/confirm?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ actionId: toCard2, action: 'confirm' }),
    });
    assert.equal(toConfirm2.status, 409, 'interrupted 状态未知后再次执行相同 bizOpKey 必须被 409 阻断');

    // R06 /rewind 与 R02 DELETE 不删审计与用量记录
    console.log('[e2e] Phase 2/3: 验证撤回与删除会话保留 Run 与 ToolExecution 审计记录...');
    const detailBeforeRewind = await (
      await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}?scopeId=tg`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })
    ).json();
    const firstUserMsg = detailBeforeRewind.messages.find((m) => m.role === 'user');
    assert.ok(firstUserMsg?.id);
    const rewindRes = await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}/rewind?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ messageId: firstUserMsg.id }),
    });
    assert.equal(rewindRes.status, 200);
    const orphanActionsAfterRewind = await prisma.lingGoPendingAction.count({
      where: { conversationId: p2ConvId },
    });
    assert.equal(orphanActionsAfterRewind, 0, 'relationMode="prisma" 下 /rewind 必须清理已撤回消息关联的 PendingAction 孤儿记录');

    const delConvRes = await fetch(`${baseUrl}/api/linggo/conversations/${p2ConvId}?scopeId=tg`, {
      method: 'DELETE',
      headers: { 'x-linggo-test-session': 'sess-alice' },
    });
    assert.equal(delConvRes.status, 200);

    // ==================== Phase 4: 受控配置乐观锁与防回显、用量权限与团队汇总 ====================
    console.log('[e2e] Phase 4: /config 权限/乐观锁/密钥不回显 + /usage 团队汇总脱敏...');
    // Alice 无配置权限 -> 403
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })).status,
      403
    );

    // Admin 读取配置 -> 200 且不含任何明文密钥
    const cfgGet1 = await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
      headers: { 'x-linggo-test-session': 'sess-admin' },
    });
    assert.equal(cfgGet1.status, 200);
    const cfgRawText = await cfgGet1.text();
    assert.ok(!cfgRawText.includes('server-managed-demo-key'), '配置接口严禁泄露服务端明文密钥');
    const cfgData1 = JSON.parse(cfgRawText);
    assert.equal(cfgData1.version, 0);

    // 传入任意 apiBaseUrl/apiKey 必须被 400 拒绝
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
        method: 'PUT',
        headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
        body: JSON.stringify({
          connectionId: 'openai-prod',
          model: 'gpt-4o-mini',
          apiBaseUrl: ['http', '//169.254.169.254/latest'].join(':'),
          version: 0,
        }),
      })).status,
      400,
      '禁止前端直接传入任意 apiBaseUrl'
    );

    // Admin 正常保存配置（version 0 -> 1）
    const cfgPut1 = await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
      method: 'PUT',
      headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'openai-prod',
        model: 'gpt-4o-mini',
        version: 0,
      }),
    });
    assert.equal(cfgPut1.status, 200);
    assert.equal((await cfgPut1.json()).version, 1);

    // 陈旧 expectedVersion=0 再次写入必须返回 409
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
        method: 'PUT',
        headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
        body: JSON.stringify({
          connectionId: 'gemini-prod',
          model: 'gemini-2.5-flash',
          version: 0,
        }),
      })).status,
      409,
      '陈旧配置版本写入必须返回 409'
    );

    // Admin 探测受控连接
    const cfgTest = await fetch(`${baseUrl}/api/linggo/config?scopeId=tg`, {
      method: 'POST',
      headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
      body: JSON.stringify({ connectionId: 'openai-prod', model: 'gpt-4o-mini' }),
    });
    assert.equal(cfgTest.status, 200);
    assert.equal((await cfgTest.json()).ok, true);

    // R09 /usage: Alice 只能看 self，不能看 workspace/all；Admin 可看 workspace 汇总但不能看 all
    const usageSelf = await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg`, {
      headers: { 'x-linggo-test-session': 'sess-alice' },
    });
    assert.equal(usageSelf.status, 200);
    const usageSelfJson = await usageSelf.json();
    assert.equal(usageSelfJson.view, 'self');
    assert.ok(usageSelfJson.items.length >= 3, '个人用量应保留已删除会话的历史 Run 记录');

    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg&view=workspace`, {
        headers: { 'x-linggo-test-session': 'sess-alice' },
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg&view=all`, {
        headers: { 'x-linggo-test-session': 'sess-admin' },
      })).status,
      403,
      'scope=all 即使是管理员也必须禁止'
    );

    const usageWs = await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg&view=workspace`, {
      headers: { 'x-linggo-test-session': 'sess-admin' },
    });
    assert.equal(usageWs.status, 200);
    const usageWsText = await usageWs.text();
    assert.ok(!usageWsText.includes('t1:user-alice'), '团队汇总不得泄露任何个人 ownerSub');
    assert.ok(!usageWsText.includes('conversationId'), '团队汇总不得泄露任何 conversationId');
    const usageWsJson = JSON.parse(usageWsText);
    assert.equal(usageWsJson.view, 'workspace');
    assert.ok(usageWsJson.summary.length >= 1 && usageWsJson.summary[0].runCount >= 3);

    // 费率乐观锁更新
    const rates1 = await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg`, {
      method: 'PUT',
      headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
      body: JSON.stringify({ rates: { 'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 } }, version: 0 }),
    });
    assert.equal(rates1.status, 200);
    assert.equal((await rates1.json()).version, 1);
    assert.equal(
      (await fetch(`${baseUrl}/api/linggo/usage?scopeId=tg`, {
        method: 'PUT',
        headers: { 'x-linggo-test-session': 'sess-admin', 'content-type': 'application/json' },
        body: JSON.stringify({ rates: { 'gpt-4o-mini': { inputPer1M: 0.2, outputPer1M: 0.8 } }, version: 0 }),
      })).status,
      409
    );

    // ==================== A15: 模拟进程崩溃遗留 running/executing -> 重启自动恢复 interrupted ====================
    console.log('[e2e] Phase 2/3: 注入崩溃遗留状态并重启服务验证自动恢复...');
    await prisma.$transaction(async (tx) => {
      await tx.lingGoConversation.update({
        where: { id: aliceTgConvId },
        data: { activeRunId: 'crashed-run-001' },
      });
      await tx.lingGoRun.create({
        data: {
          runId: 'crashed-run-001',
          clientRequestId: 'crashed-req-001',
          ownerSub: 't1:user-alice',
          scopeId: 't1:tg',
          conversationId: aliceTgConvId,
          requestFingerprint: 'crashed-fp',
          status: 'running',
        },
      });
      await tx.lingGoToolExecution.create({
        data: {
          operationId: 'crashed-op-001',
          runId: 'crashed-run-001',
          ownerSub: 't1:user-alice',
          scopeId: 't1:tg',
          conversationId: aliceTgConvId,
          toolName: 'memo_create',
          bizOpKey: 'crashed-biz-key-001',
          status: 'running',
          requestId: 'crashed-req-id',
        },
      });
    });

    console.log('[next] 重启服务进程验证历史恢复与崩溃状态自动收敛...');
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

    // 校验崩溃遗留状态已被启动恢复收敛为 interrupted 且释放 activeRunId
    const recoveredConv = await prisma.lingGoConversation.findUnique({ where: { id: aliceTgConvId } });
    const recoveredRun = await prisma.lingGoRun.findUnique({ where: { runId: 'crashed-run-001' } });
    const recoveredExec = await prisma.lingGoToolExecution.findUnique({ where: { operationId: 'crashed-op-001' } });
    assert.equal(recoveredConv?.activeRunId, null, '重启后 activeRunId 必须释放');
    assert.equal(recoveredRun?.status, 'interrupted', '重启后遗留 running Run 必须转为 interrupted');
    assert.equal(recoveredExec?.status, 'interrupted', '重启后遗留 running ToolExecution 必须转为 interrupted');

    // 校验 HostMemo 仅存在 1 条且已被软删除，LingGoToolExecution 审计表完整保留
    const memoRows = await prisma.hostMemo.findMany({ where: { scopeId: 't1:tg', ownerSub: 't1:user-alice' } });
    assert.equal(memoRows.length, 1, '防重后应仅存在 1 条备忘');
    assert.ok(memoRows[0].deletedAt !== null, '备忘应已被唯一一次确认软删除');
    const delExecRows = await prisma.lingGoToolExecution.findMany({
      where: {
        scopeId: 't1:tg',
        toolName: 'memo_delete',
        bizOpKey: `memo_delete:${memoId}`,
        status: 'succeeded',
      },
    });
    assert.equal(delExecRows.length, 1, 'memo_delete 审计记录应恰好 1 条 succeeded');

    console.log('[PASS] Phase 0–4 全链路真实 MySQL 隔离、20 并发抢占、业务防重、配置乐观锁、团队汇总与崩溃重启恢复验收全部通过！');
  } finally {
    await server.stop();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
