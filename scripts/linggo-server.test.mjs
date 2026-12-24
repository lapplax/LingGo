import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(import.meta.url);

// 优先复用 demo 或 nextjs-production 中的 typescript；在无 node_modules 的干净 git archive 下回退至 Node 内置 stripTypeScriptTypes
function loadOptionalTypescript() {
  for (const rel of ['demo/node_modules/typescript', 'examples/nextjs-production/node_modules/typescript']) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) {
      try {
        return require(abs);
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

const ts = loadOptionalTypescript();

function compileTsModulesToTemp() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linggo-v18-test-'));
  const files = [
    'src/lib/linggo-core/scope.ts',
    'src/lib/linggo-core/types.ts',
    'src/lib/linggo-core/history.ts',
    'src/lib/linggo-core/pricing.ts',
    'src/lib/linggo-core/context-pruner.ts',
    'src/lib/linggo-core/run-manager.ts',
    'src/lib/linggo-server/biz-key.ts',
    'src/lib/linggo-server/errors.ts',
    'src/lib/linggo-server/types.ts',
    'src/lib/linggo-server/request.ts',
    'src/lib/linggo-server/middleware.ts',
    'src/lib/linggo-server/guards.ts',
    'src/lib/linggo-server/handlers.ts',
    'src/lib/linggo-server/confirm-handler.ts',
    'src/lib/linggo-server/config-usage-handlers.ts',
    'src/lib/linggo-server/addons/tool-loopback.ts',
    'src/lib/linggo-server/index.ts',
  ];

  for (const rel of files) {
    const abs = path.join(repoRoot, rel);
    const src = fs.readFileSync(abs, 'utf8');
    let jsText;
    if (ts) {
      const out = ts.transpileModule(src, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
        },
        fileName: abs,
      });
      jsText = out.outputText;
    } else if (typeof stripTypeScriptTypes === 'function') {
      jsText = stripTypeScriptTypes(src, { mode: 'strip' });
    } else {
      throw new Error('需要 demo/node_modules/typescript 或 Node >= 22.13 stripTypeScriptTypes');
    }
    // 补齐相对导入的 .mjs 扩展名
    const rewritten = jsText.replace(
      /(from\s+['"])(\.\.?\/[^'"]+)(['"])/g,
      (_, a, spec, b) => (spec.endsWith('.mjs') ? `${a}${spec}${b}` : `${a}${spec}.mjs${b}`)
    );
    const dest = path.join(tmpDir, rel.replace(/\.ts$/, '.mjs'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, rewritten, 'utf8');
  }
  return tmpDir;
}

const tmpOut = compileTsModulesToTemp();
const scopeMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-core/scope.mjs')).href);
const historyMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-core/history.mjs')).href);
const prunerMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-core/context-pruner.mjs')).href);
const runMgrMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-core/run-manager.mjs')).href);
const serverMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-server/index.mjs')).href);
const loopbackMod = await import(
  pathToFileURL(path.join(tmpOut, 'src/lib/linggo-server/addons/tool-loopback.mjs')).href
);

// 构造支持多用户、多工作区隔离的内存异步仓储（模拟 MySQL forContext 契约）
function createMockProductionStore({ available = true } = {}) {
  let nextConvId = 1;
  let nextMsgId = 1;
  const conversations = [];
  const messages = [];
  const runs = [];

  return {
    available,
    conversations,
    messages,
    runs,
    async isAvailable() {
      return this.available;
    },
    forContext(ctx) {
      const scopeId = ctx.scopeId;
      const ownerSub = ctx.actor.sub;
      return {
        async listConversations({ limit = 30 } = {}) {
          const items = conversations
            .filter((c) => c.scopeId === scopeId && c.ownerSub === ownerSub)
            .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id)
            .slice(0, limit)
            .map((c) => ({
              id: c.id,
              title: c.title,
              lastPath: c.lastPath,
              createdAt: c.createdAt.toISOString(),
              updatedAt: c.updatedAt.toISOString(),
              isRunning: false,
              hasPendingAction: false,
            }));
          return { items, nextCursor: null };
        },
        async createConversation({ title = '新对话', lastPath = '/' } = {}) {
          const now = new Date();
          const row = {
            id: nextConvId++,
            scopeId,
            ownerSub,
            title,
            lastPath,
            createdAt: now,
            updatedAt: now,
          };
          conversations.push(row);
          return {
            id: row.id,
            title: row.title,
            lastPath: row.lastPath,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            isRunning: false,
            hasPendingAction: false,
          };
        },
        async getConversationDetail(conversationId) {
          const conv = conversations.find(
            (c) => c.id === conversationId && c.scopeId === scopeId && c.ownerSub === ownerSub
          );
          if (!conv) return null;
          const msgs = messages
            .filter((m) => m.conversationId === conv.id)
            .sort((a, b) => a.id - b.id)
            .map((m) => ({
              id: m.id,
              conversationId: m.conversationId,
              role: m.role,
              content: m.content,
              callId: null,
              toolEvents: [],
              attachments: [],
              pendingActions: [],
              createdAt: m.createdAt.toISOString(),
            }));
          return {
            conversation: {
              id: conv.id,
              title: conv.title,
              lastPath: conv.lastPath,
              createdAt: conv.createdAt.toISOString(),
              updatedAt: conv.updatedAt.toISOString(),
              isRunning: false,
              hasPendingAction: false,
            },
            messages: msgs,
          };
        },
        async saveTextChatTurn(input) {
          let conv;
          if (input.conversationId !== undefined) {
            conv = conversations.find(
              (c) => c.id === input.conversationId && c.scopeId === scopeId && c.ownerSub === ownerSub
            );
            if (!conv) {
              throw new serverMod.LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
            }
            conv.updatedAt = new Date();
          } else {
            const now = new Date();
            conv = {
              id: nextConvId++,
              scopeId,
              ownerSub,
              title: input.title || '新对话',
              lastPath: input.lastPath || '/',
              createdAt: now,
              updatedAt: now,
            };
            conversations.push(conv);
          }
          runs.push({ ...input, scopeId, ownerSub, conversationId: conv.id });
          const userMsg = {
            id: nextMsgId++,
            conversationId: conv.id,
            role: 'user',
            content: input.userContent,
            createdAt: new Date(),
          };
          const assistantMsg = {
            id: nextMsgId++,
            conversationId: conv.id,
            role: 'assistant',
            content: input.assistantContent,
            createdAt: new Date(),
          };
          messages.push(userMsg, assistantMsg);
          return {
            conversationId: conv.id,
            title: conv.title,
            userMessageId: userMsg.id,
            assistantMessage: {
              id: assistantMsg.id,
              conversationId: conv.id,
              role: 'assistant',
              content: assistantMsg.content,
              callId: null,
              toolEvents: [],
              attachments: [],
              pendingActions: [],
              createdAt: assistantMsg.createdAt.toISOString(),
            },
          };
        },
      };
    },
  };
}

function createTestResolver() {
  const sessions = {
    alice: {
      sub: 't1:alice',
      defaultScope: '1',
      grants: {
        tg: { internal: 't1:tg', perms: new Set(['agent:use', 'agent:chat']) },
        TG: { internal: 't1:TG', perms: new Set(['agent:use', 'agent:chat']) },
        sg: { internal: 't1:sg', perms: new Set(['agent:use']) }, // 只读，无 chat 权
        '0': { internal: 't1:0', perms: new Set(['agent:use', 'agent:chat']) },
        '1': { internal: 't1:1', perms: new Set(['agent:use', 'agent:chat']) },
        '01': { internal: 't1:01', perms: new Set(['agent:use', 'agent:chat']) },
      },
    },
    bob: {
      sub: 't1:bob',
      defaultScope: 'tg',
      grants: {
        tg: { internal: 't1:tg', perms: new Set(['agent:use', 'agent:chat']) },
      },
    },
    t2alice: {
      sub: 't2:alice',
      defaultScope: 'tg',
      grants: {
        tg: { internal: 't2:tg', perms: new Set(['agent:use', 'agent:chat']) },
      },
    },
  };

  return async (request, requestedScopeId) => {
    const token = request.headers.get('x-test-session');
    if (!token || !sessions[token]) {
      throw new serverMod.LingGoHttpError('UNAUTHENTICATED', '未登录', 401);
    }
    const user = sessions[token];
    const ext = requestedScopeId ?? user.defaultScope;
    const grant = user.grants[ext];
    if (!grant) {
      throw new serverMod.LingGoHttpError('FORBIDDEN', '无权访问目标工作区', 403);
    }
    return {
      requestId: serverMod.createRequestId(request),
      actor: { sub: user.sub },
      scopeId: grant.internal,
      requestedScopeId,
      can: (p) => grant.perms.has(p),
    };
  };
}

test('scope.ts: 规范化 0/"0"、1/"1"、"01"、TG/tg 与非法输入拒绝', () => {
  assert.deepEqual(scopeMod.normalizeScopeId(0), { ok: true, value: '0' });
  assert.deepEqual(scopeMod.normalizeScopeId('0'), { ok: true, value: '0' });
  assert.deepEqual(scopeMod.normalizeScopeId(1), { ok: true, value: '1' });
  assert.deepEqual(scopeMod.normalizeScopeId('1'), { ok: true, value: '1' });
  assert.deepEqual(scopeMod.normalizeScopeId('01'), { ok: true, value: '01' });
  assert.deepEqual(scopeMod.normalizeScopeId('TG'), { ok: true, value: 'TG' });
  assert.deepEqual(scopeMod.normalizeScopeId('tg'), { ok: true, value: 'tg' });

  for (const bad of ['', ' ', ' tg', 'tg ', -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, {}, 'a'.repeat(65), 'tg\0']) {
    const res = scopeMod.normalizeScopeId(bad);
    assert.equal(res.ok, false, `Expected invalid for ${String(bad)}`);
    assert.equal(res.code, 'INVALID_SCOPE_ID');
  }
});

test('scope.ts: 区分缺省与 0，并检测 siteId/scopeId 与重复参数冲突', () => {
  const omitted = scopeMod.resolveRequestedScopeId([{ source: 'query.scopeId', values: [] }]);
  assert.deepEqual(omitted, { ok: true, provided: false, scopeId: null });

  const zero = scopeMod.resolveRequestedScopeId([
    { source: 'query.siteId', values: ['0'] },
    { source: 'body.scopeId', values: [0] },
  ]);
  assert.deepEqual(zero, { ok: true, provided: true, scopeId: '0' });

  const conflict = scopeMod.resolveRequestedScopeId([
    { source: 'query.siteId', values: ['1'] },
    { source: 'body.scopeId', values: ['01'] },
  ]);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, 'SCOPE_ID_CONFLICT');

  const caseConflict = scopeMod.resolveRequestedScopeId([
    { source: 'query.scopeId', values: ['tg', 'TG'] },
  ]);
  assert.equal(caseConflict.ok, false);
  assert.equal(caseConflict.code, 'SCOPE_ID_CONFLICT');
});

test('linggo-server R01/R02/R03: 鉴权 401/403、零值 0 归属、双账号与跨租户隔离 404 及流式对话', async () => {
  const store = createMockProductionStore();
  const resolveContext = createTestResolver();
  const convHandlers = serverMod.createConversationsHandlers({ resolveContext, store });
  const detailHandlers = serverMod.createConversationDetailHandlers({ resolveContext, store });
  const chatHandler = serverMod.createChatHandler({
    resolveContext,
    store,
    async generateReply({ ctx, userContent, onTextDelta }) {
      const text = `echo(${ctx.scopeId}/${ctx.actor.sub}): ${userContent}`;
      onTextDelta(text);
      return { content: text, model: 'mock' };
    },
  });

  // 1. 未登录返回 401
  const r401 = await convHandlers.GET(new Request('http://localhost/api/linggo/conversations'));
  assert.equal(r401.status, 401);

  // 2. 冲突参数返回 400
  const r400 = await convHandlers.GET(
    new Request('http://localhost/api/linggo/conversations?siteId=1&scopeId=2', {
      headers: { 'x-test-session': 'alice' },
    })
  );
  assert.equal(r400.status, 400);
  const b400 = await r400.json();
  assert.equal(b400.code, 'SCOPE_ID_CONFLICT');

  // 3. Alice 默认选中 1，显式传 0 和 "0" 归属工作区 t1:0（不回落 1）
  const rCreate0 = await convHandlers.POST(
    new Request('http://localhost/api/linggo/conversations', {
      method: 'POST',
      headers: { 'x-test-session': 'alice', 'content-type': 'application/json' },
      body: JSON.stringify({ siteId: 0, title: '零号工作区会话' }),
    })
  );
  assert.equal(rCreate0.status, 201);
  const bCreate0 = await rCreate0.json();
  assert.equal(bCreate0.scopeId, 't1:0');

  const rList0 = await convHandlers.GET(
    new Request('http://localhost/api/linggo/conversations?scopeId=0', {
      headers: { 'x-test-session': 'alice' },
    })
  );
  assert.equal(rList0.status, 200);
  const bList0 = await rList0.json();
  assert.equal(bList0.conversations.length, 1);
  assert.equal(bList0.conversations[0].id, bCreate0.conversation.id);

  // 4. Alice 在 tg 发起流式聊天，Bob（同空间 t1:tg）与 Tenant2-Alice（异租户 t2:tg）均返回 404
  const rChat = await chatHandler.POST(
    new Request('http://localhost/api/linggo/chat', {
      method: 'POST',
      headers: { 'x-test-session': 'alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'tg', message: '你好 TG' }),
    })
  );
  assert.equal(rChat.status, 200);
  const ndjsonLines = (await rChat.text()).trim().split('\n').map((l) => JSON.parse(l));
  const metaEvt = ndjsonLines.find((e) => e.type === 'meta');
  const doneEvt = ndjsonLines.find((e) => e.type === 'done');
  assert.ok(metaEvt && doneEvt);
  assert.match(doneEvt.assistantMessage.content, /t1:tg\/t1:alice/);

  const bobDetail = await detailHandlers.GET(
    new Request(`http://localhost/api/linggo/conversations/${metaEvt.conversationId}?scopeId=tg`, {
      headers: { 'x-test-session': 'bob' },
    }),
    { params: Promise.resolve({ id: String(metaEvt.conversationId) }) }
  );
  assert.equal(bobDetail.status, 404);

  const t2Detail = await detailHandlers.GET(
    new Request(`http://localhost/api/linggo/conversations/${metaEvt.conversationId}?scopeId=tg`, {
      headers: { 'x-test-session': 't2alice' },
    }),
    { params: Promise.resolve({ id: String(metaEvt.conversationId) }) }
  );
  assert.equal(t2Detail.status, 404);

  // 5. Alice 在 sg 只有只读权，发起聊天返回 403
  const sgChat = await chatHandler.POST(
    new Request('http://localhost/api/linggo/chat', {
      method: 'POST',
      headers: { 'x-test-session': 'alice', 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: 'sg', message: '尝试越权写聊天' }),
    })
  );
  assert.equal(sgChat.status, 403);

  // 6. 数据库不可用返回 503，缺鉴权解析器返回 503
  store.available = false;
  const r503 = await convHandlers.GET(
    new Request('http://localhost/api/linggo/conversations?scopeId=tg', {
      headers: { 'x-test-session': 'alice' },
    })
  );
  assert.equal(r503.status, 503);

  const unconfigured = serverMod.createConversationsHandlers({ store });
  const rNoAuth = await unconfigured.GET(new Request('http://localhost/api/linggo/conversations'));
  assert.equal(rNoAuth.status, 503);
});

test('MySQL 跨版本 DDL 静态检查：utf8mb4_bin、STORED 生成列与非外键审计表', () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, 'templates/prisma/migrations/0001_linggo_v17_mysql.sql'),
    'utf8'
  );
  assert.match(sql, /COLLATE utf8mb4_bin/);
  assert.doesNotMatch(sql, /utf8mb4_0900_bin/, '不应硬编码仅 8.0.17+ 支持的 utf8mb4_0900_bin');
  assert.match(sql, /`activeBizOpKey` VARCHAR\(128\) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin/);
  assert.match(sql, /GENERATED ALWAYS AS \(CASE WHEN `status` = 'failed' THEN NULL ELSE `bizOpKey` END\) STORED/);
  assert.match(sql, /UNIQUE INDEX `uq_linggo_tool_exec_bizop` \(`scopeId`, `toolName`, `activeBizOpKey`\)/);
  // 确认 LingGoRun 与 LingGoToolExecution 不含外键约束
  const runSection = sql.split('CREATE TABLE IF NOT EXISTS `LingGoRun`')[1].split('CREATE TABLE')[0];
  const execSection = sql.split('CREATE TABLE IF NOT EXISTS `LingGoToolExecution`')[1];
  assert.doesNotMatch(runSection, /FOREIGN KEY/);
  assert.doesNotMatch(execSection, /FOREIGN KEY/);
});

test('C2 context-pruner: O(N) 裁剪保持原有图像剔除、大 JSON 折叠与首轮边界裁剪语义', () => {
  const largeJson = JSON.stringify({
    ok: true,
    summary: 'done',
    sectionId: 'sec_1',
    hugePayload: 'x'.repeat(2500),
  });
  const items = [
    {
      type: 'message',
      role: 'user',
      content: [
        { type: 'input_text', text: 'first turn' },
        { type: 'input_image', image_url: 'https://example.com/1.png' },
      ],
    },
    { type: 'function_call', call_id: 'c1', name: 'tool_a', arguments: '{}' },
    { type: 'function_call_output', call_id: 'c1', output: largeJson },
    {
      type: 'message',
      role: 'user',
      content: [
        { type: 'input_text', text: 'second turn' },
        { type: 'input_image', image_url: 'https://example.com/2.png' },
        { type: 'input_image', image_url: 'https://example.com/3.png' },
      ],
    },
    { type: 'message', role: 'assistant', content: 'reply 2' },
    { type: 'message', role: 'user', content: 'third turn' },
    { type: 'message', role: 'assistant', content: 'reply 3' },
    { type: 'message', role: 'user', content: 'fourth turn' },
    { type: 'message', role: 'assistant', content: 'reply 4' },
  ];

  const pruned = prunerMod.pruneAgentContext(items, {
    maxImages: 2,
    keepRecentToolOutputs: 0,
    foldToolOutputThreshold: 1000,
    maxTotalChars: 400,
  });
  assert.equal(pruned.strippedImages, 1);
  assert.equal(pruned.foldedToolOutputs, 1);
  assert.ok(pruned.droppedEarlyItems >= 1);
  assert.equal(pruned.items[0].role, 'user');
});

test('C3 run-manager + /stream: seq 自增、afterSeq 增量重放、custom 事件与 0-SQL 内存快路径', async () => {
  const active = runMgrMod.createActiveRun({
    runId: 'run_c3_test',
    conversationId: 88,
    ownerSub: 't1:alice',
    siteId: 't1:tg',
    userMessageId: 10,
  });
  runMgrMod.emitRunEvent(active, { type: 'meta', conversationId: 88, title: 'C3', userMessageId: 10, runId: 'run_c3_test' });
  runMgrMod.emitRunEvent(active, { type: 'text_delta', delta: 'hello ' });
  runMgrMod.emitRunEvent(active, { type: 'text_delta', delta: 'world' });
  runMgrMod.emitCustomRunEvent(active, 'gm.snapshot', { step: 2 });
  runMgrMod.finishRun(active, 'completed');

  assert.equal(active.eventEntries.length, 4);
  assert.deepEqual(
    active.eventEntries.map((e) => e.seq),
    [1, 2, 3, 4]
  );

  let detailQueryCount = 0;
  let existsQueryCount = 0;
  const mockStore = {
    isAvailable: () => true,
    forContext: () => ({
      async getConversationDetail() {
        detailQueryCount += 1;
        return null;
      },
      async conversationExists() {
        existsQueryCount += 1;
        return true;
      },
    }),
  };

  const resolveContext = createTestResolver();
  const streamHandler = serverMod.createConversationStreamHandler({ resolveContext, store: mockStore });
  const res = await streamHandler.GET(
    new Request('http://localhost/api/linggo/conversations/88/stream?scopeId=tg&afterSeq=2', {
      headers: { 'x-test-session': 'alice' },
    }),
    { params: Promise.resolve({ id: '88' }) }
  );
  assert.equal(res.status, 200);
  const replayed = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(detailQueryCount, 0, '命中活跃运行内存快路径时不应查询 getConversationDetail');
  assert.equal(existsQueryCount, 0, '命中活跃运行内存快路径时不应查询 conversationExists');
  assert.deepEqual(
    replayed.map((e) => e.seq),
    [3, 4],
    'afterSeq=2 应仅增量重放 seq > 2 的剩余事件'
  );
  assert.equal(replayed[0].delta, 'world');
  assert.equal(replayed[1].type, 'custom');
  assert.equal(replayed[1].event, 'gm.snapshot');
  runMgrMod.clearActiveRun(88);
});

test('v1.8 扩展槽 U1/U2/U3: TExtras 透传、use(middleware) 在 claimPendingAction 前拦截、confirm decision/action 兼容、addon-tool-loopback 与 /usage dashboard', async () => {
  let pendingRow = {
    id: 501,
    conversationId: 77,
    messageId: 12,
    callId: 'call_ext_501',
    ownerSub: 't1:alice',
    scopeId: 't1:tg',
    operationId: 'op_501',
    toolName: 'archive_sensitive_action',
    toolVersion: '1',
    targetRef: 'doc:9',
    targetVersion: '1',
    toolTitle: '归档敏感操作',
    args: { archived: true },
    status: 'pending',
    resultSummary: null,
    errorMessage: null,
    expiresAt: new Date(Date.now() + 60_000),
  };
  let claimCalls = 0;
  const appendedMessages = [];
  const kvStore = new Map();

  const mockStore = {
    isAvailable: () => true,
    forContext(ctx) {
      return {
        async listConversations() {
          return { items: [], nextCursor: null };
        },
        async createConversation() {
          throw new Error('unused');
        },
        async getConversationDetail() {
          return null;
        },
        async saveTextChatTurn() {
          throw new Error('unused');
        },
        async getPendingAction(id) {
          return id === pendingRow.id && ctx.scopeId === pendingRow.scopeId ? pendingRow : null;
        },
        async cancelPendingAction(id) {
          if (id !== pendingRow.id) return null;
          pendingRow = { ...pendingRow, status: 'cancelled' };
          return {
            id: pendingRow.id,
            conversationId: pendingRow.conversationId,
            messageId: pendingRow.messageId,
            callId: pendingRow.callId,
            operationId: pendingRow.operationId,
            toolName: pendingRow.toolName,
            toolTitle: pendingRow.toolTitle,
            args: pendingRow.args,
            status: 'cancelled',
            expiresAt: pendingRow.expiresAt.toISOString(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        },
        async claimPendingAction(input) {
          claimCalls += 1;
          pendingRow = { ...pendingRow, status: 'executing' };
          return pendingRow;
        },
        async completeToolExecution(input) {
          pendingRow = {
            ...pendingRow,
            status: input.pendingActionStatus ?? 'confirmed',
            resultSummary: input.resultSummary ?? null,
          };
          return {
            id: pendingRow.id,
            conversationId: pendingRow.conversationId,
            messageId: pendingRow.messageId,
            callId: pendingRow.callId,
            operationId: pendingRow.operationId,
            toolName: pendingRow.toolName,
            toolTitle: pendingRow.toolTitle,
            args: pendingRow.args,
            status: pendingRow.status,
            resultSummary: pendingRow.resultSummary ?? undefined,
            expiresAt: pendingRow.expiresAt.toISOString(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        },
        async appendMessage(input) {
          appendedMessages.push(input);
          return {
            id: 900 + appendedMessages.length,
            conversationId: input.conversationId,
            role: input.role,
            content: input.content,
            callId: input.callId ?? null,
            toolEvents: [],
            attachments: [],
            pendingActions: [],
            meta: input.meta ?? undefined,
            createdAt: new Date().toISOString(),
          };
        },
        async getKvSetting(key) {
          return kvStore.get(key) ?? null;
        },
        async putKvSetting(key, value, expectedVersion) {
          const prev = kvStore.get(key);
          const curVer = prev?.version ?? 0;
          if (expectedVersion !== undefined && expectedVersion !== curVer) {
            throw new serverMod.LingGoHttpError('CONFLICT', 'version mismatch', 409);
          }
          const next = {
            scopeId: ctx.scopeId,
            settingKey: key,
            value,
            version: curVer + 1,
            updatedAt: new Date().toISOString(),
          };
          kvStore.set(key, next);
          return next;
        },
        async getSelfUsage() {
          return [
            {
              runId: 'run_u1',
              conversationId: 77,
              conversationTitle: '私人标题不应出现在workspace',
              userPrompt: '私人提问',
              status: 'completed',
              model: 'gpt-5-mini',
              inputTokens: 1000,
              outputTokens: 500,
              totalTokens: 1500,
              durationMs: 1200,
              steps: 2,
              toolCount: 1,
              estimatedCostUsd: null,
              partial: false,
              startedAt: new Date().toISOString(),
              finishedAt: new Date().toISOString(),
            },
          ];
        },
        async getWorkspaceUsageSummary() {
          return [
            {
              dateUtc: new Date().toISOString().slice(0, 10),
              model: 'gpt-5-mini',
              runCount: 3,
              partialCount: 0,
              inputTokens: 3000,
              outputTokens: 1000,
              totalTokens: 4000,
              durationMs: 3600,
              estimatedCostUsd: null,
            },
          ];
        },
      };
    },
  };

  // 自定义上下文携带 TExtras（verifiedDeviceId + isArchived）
  const resolveContextWithExtras = async (req, requestedScopeId) => ({
    requestId: serverMod.createRequestId(req),
    actor: { sub: 't1:alice' },
    scopeId: 't1:tg',
    requestedScopeId,
    extras: {
      isArchived: req.headers.get('x-archived') === '1',
      verifiedDeviceId: req.headers.get('x-device-id') || undefined,
    },
    can: () => true,
  });

  // 1) before 中间件（归档锁 / DeviceGuard）在 claimPendingAction 之前拦截 -> PendingAction 仍为 pending，claimCalls=0
  const archiveAndDeviceGuard = async (mwCtx, next) => {
    if (mwCtx.ctx.extras?.isArchived) {
      throw new serverMod.LingGoHttpError('FORBIDDEN', '对象已归档锁止', 403);
    }
    if (!mwCtx.ctx.extras?.verifiedDeviceId) {
      throw new serverMod.LingGoHttpError('FORBIDDEN', '缺少设备鉴权', 403);
    }
    mwCtx.extraReceipt.deviceId = mwCtx.ctx.extras.verifiedDeviceId;
    mwCtx.extraReceipt.ok = 'attempted_overwrite'; // 不应覆盖保留字段 ok
    await next();
  };

  const confirmHandler = serverMod.createConfirmHandler({
    resolveContext: resolveContextWithExtras,
    store: mockStore,
    middlewares: [archiveAndDeviceGuard, loopbackMod.createToolLoopbackMiddleware()],
    tools: [
      {
        name: 'archive_sensitive_action',
        title: '归档敏感操作',
        risk: 'destructive',
        buildBizOpKey: () => 'arch:501',
        execute: async () => ({
          outcome: 'succeeded',
          receiptId: 'rcpt_501',
          summary: '已执行并回执',
        }),
      },
    ],
  });

  // action & decision 不一致返回 400
  const mismatchRes = await confirmHandler.POST(
    new Request('http://localhost/api/linggo/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'dev-1' },
      body: JSON.stringify({ actionId: 501, action: 'confirm', decision: 'cancel' }),
    })
  );
  assert.equal(mismatchRes.status, 400);

  // 归档拦截 403，PendingAction 保持 pending，claimPendingAction 从未触发
  const blockedRes = await confirmHandler.POST(
    new Request('http://localhost/api/linggo/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-archived': '1', 'x-device-id': 'dev-1' },
      body: JSON.stringify({ actionId: 501, decision: 'confirm' }),
    })
  );
  assert.equal(blockedRes.status, 403);
  assert.equal(claimCalls, 0);
  assert.equal(pendingRow.status, 'pending');

  // 正常用 decision='confirm' 放行：合并 extraReceipt（保留 ok=true），并触发 addon-tool-loopback 写入 role='tool'
  const okConfirmRes = await confirmHandler.POST(
    new Request('http://localhost/api/linggo/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'dev-99' },
      body: JSON.stringify({ actionId: 501, decision: 'confirm' }),
    })
  );
  assert.equal(okConfirmRes.status, 200);
  const okJson = await okConfirmRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.deviceId, 'dev-99');
  assert.equal(appendedMessages.length, 1);
  assert.equal(appendedMessages[0].role, 'tool');
  assert.equal(appendedMessages[0].callId, 'call_ext_501');

  // 2) history.toAgentMessageView 兼容独立 thinking / metaJson
  const msgView = historyMod.toAgentMessageView(
    {
      id: 1,
      conversationId: 77,
      role: 'assistant',
      content: 'ok',
      callId: null,
      functionCallsJson: null,
      toolEventsJson: null,
      attachmentsJson: null,
      thinking: 'chain of thought',
      metaJson: JSON.stringify({ card: 'game_snapshot', step: 3 }),
      createdAt: new Date(),
    },
    new Map()
  );
  assert.equal(msgView.thinking, 'chain of thought');
  assert.deepEqual(msgView.meta, { card: 'game_snapshot', step: 3 });

  // 3) /usage GET 返回 dashboard & workspace records 严格为空，PUT 支持单模型与全量更新
  const usageHandlers = serverMod.createUsageHandlers({
    resolveContext: resolveContextWithExtras,
    store: mockStore,
  });

  const putSingle = await usageHandlers.PUT(
    new Request('http://localhost/api/linggo/usage', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5-mini', inputPer1M: 2.0, outputPer1M: 8.0 }),
    })
  );
  assert.equal(putSingle.status, 200);
  const putJson = await putSingle.json();
  assert.equal(putJson.rates['gpt-5-mini'].inputPer1M, 2.0);

  const getSelf = await usageHandlers.GET(
    new Request('http://localhost/api/linggo/usage?view=self&days=30')
  );
  assert.equal(getSelf.status, 200);
  const selfJson = await getSelf.json();
  assert.ok(selfJson.dashboard);
  assert.equal(selfJson.dashboard.records.length, 1);
  assert.equal(selfJson.dashboard.byModel[0].isCustomRate, true);

  const getWs = await usageHandlers.GET(
    new Request('http://localhost/api/linggo/usage?view=workspace&days=7')
  );
  assert.equal(getWs.status, 200);
  const wsJson = await getWs.json();
  assert.deepEqual(wsJson.dashboard.records, []);
  assert.equal(Array.isArray(wsJson.summary), true);

  const getAll = await usageHandlers.GET(
    new Request('http://localhost/api/linggo/usage?view=all')
  );
  assert.equal(getAll.status, 403);
});
