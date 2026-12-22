import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(import.meta.url);

// 使用仓库 demo 中已安装的 typescript 将 linggo-core/scope.ts 与 linggo-server/*.ts 临时转译为 ESM，兼容任意 Node 20+
const ts = require(path.join(repoRoot, 'demo/node_modules/typescript'));

function compileTsModulesToTemp() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linggo-v17-test-'));
  const files = [
    'src/lib/linggo-core/scope.ts',
    'src/lib/linggo-core/run-manager.ts',
    'src/lib/linggo-server/biz-key.ts',
    'src/lib/linggo-server/errors.ts',
    'src/lib/linggo-server/types.ts',
    'src/lib/linggo-server/request.ts',
    'src/lib/linggo-server/handlers.ts',
    'src/lib/linggo-server/confirm-handler.ts',
    'src/lib/linggo-server/config-usage-handlers.ts',
    'src/lib/linggo-server/index.ts',
  ];

  for (const rel of files) {
    const abs = path.join(repoRoot, rel);
    const src = fs.readFileSync(abs, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
      fileName: abs,
    });
    // 补齐相对导入的 .mjs 扩展名
    const rewritten = out.outputText.replace(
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
const serverMod = await import(pathToFileURL(path.join(tmpOut, 'src/lib/linggo-server/index.mjs')).href);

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
