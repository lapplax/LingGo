import crypto from 'node:crypto';
import {
  abortActiveRun,
  clearActiveRun,
  createActiveRun,
  createRunNdjsonResponse,
  emitRunEvent,
  finishRun,
  getActiveRun,
} from '../linggo-core/run-manager';
import type { AgentStreamEvent } from '../linggo-core/types';
import { validateBizOpKey } from './biz-key';
import { LingGoHttpError, toErrorJsonResponse } from './errors';
import {
  assertPermission,
  assertStoreAvailable,
  createRequestId,
  readOptionalJsonBody,
  resolveCapabilities,
  resolveRequestContext,
} from './request';
import type {
  LingGoAuditCallback,
  LingGoContextResolver,
  LingGoModelStatusProvider,
  LingGoProductionStore,
  LingGoTextReplyGenerator,
  LingGoToolDefinition,
} from './types';

function parsePositiveInt(raw: unknown, fieldName: string): number {
  const num = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof num !== 'number' || !Number.isSafeInteger(num) || num <= 0) {
    throw new LingGoHttpError('BAD_REQUEST', `${fieldName} 必须是正整数`, 400);
  }
  return num;
}

export interface ConversationsHandlersOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  getModelStatus?: LingGoModelStatusProvider;
}

/**
 * R01: /api/linggo/conversations (GET, POST)
 */
export function createConversationsHandlers(options: ConversationsHandlersOptions) {
  async function GET(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const url = new URL(request.url);
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit ? Math.min(parsePositiveInt(rawLimit, 'limit'), 100) : 30;
      const cursor = url.searchParams.get('cursor') || null;

      const scoped = store.forContext(ctx);
      const [list, capabilities, modelStatus] = await Promise.all([
        scoped.listConversations({ limit, cursor }),
        resolveCapabilities(ctx),
        options.getModelStatus
          ? options.getModelStatus(ctx)
          : {
              configured: true,
              missing: [],
              model: null,
              visionEnabled: false,
            },
      ]);

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          conversations: list.items,
          nextCursor: list.nextCursor,
          capabilities,
          config: modelStatus,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  async function POST(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : '新对话';
      const lastPath =
        typeof body.lastPath === 'string' && body.lastPath.trim()
          ? body.lastPath.trim().slice(0, 255)
          : '/';

      const scoped = store.forContext(ctx);
      const conversation = await scoped.createConversation({ title, lastPath });

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          conversation,
        },
        { status: 201, headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET, POST };
}

export interface ConversationDetailHandlersOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R02: /api/linggo/conversations/[id] (GET, DELETE)
 */
export function createConversationDetailHandlers(
  options: ConversationDetailHandlersOptions
) {
  async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveInt(resolvedParams?.id, 'conversationId');

      const scoped = store.forContext(ctx);
      const detail = await scoped.getConversationDetail(conversationId);
      if (!detail) {
        throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权访问', 404);
      }

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          conversation: detail.conversation,
          messages: detail.messages,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  async function DELETE(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      await assertPermission(ctx, 'agent:conversation:delete');
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveInt(resolvedParams?.id, 'conversationId');

      const scoped = store.forContext(ctx);
      if (!scoped.deleteConversation) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现删除会话能力', 503);
      }

      const deleted = await scoped.deleteConversation(conversationId);
      if (!deleted) {
        throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权删除', 404);
      }

      clearActiveRun(conversationId);
      await options.onAuditEvent?.({
        actorSub: ctx.actor.sub,
        scopeId: ctx.scopeId,
        event: 'conversation.deleted',
        requestId,
        at: new Date().toISOString(),
        summary: { conversationId },
      });

      return Response.json(
        { ok: true, requestId, deletedId: conversationId },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET, DELETE };
}

export interface ChatHandlerOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  generateReply: LingGoTextReplyGenerator;
  tools?: LingGoToolDefinition[];
}

/**
 * R03: /api/linggo/chat (POST)
 * - 首字节前完成鉴权、工作区校验、数据库可用性、请求去重与 activeRunId 占用
 * - 复用 run-manager 支持断线重连回放与 60 秒窗口
 * - 支持普通 write 工具落库 ToolExecution + 业务防重，以及高危操作卡生成
 */
export function createChatHandler(options: ChatHandlerOptions) {
  const toolMap = new Map<string, LingGoToolDefinition>();
  for (const t of options.tools ?? []) {
    toolMap.set(t.name, t);
  }

  async function POST(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:chat');
      const store = await assertStoreAvailable(options.store);

      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        throw new LingGoHttpError('BAD_REQUEST', '消息内容不能为空', 400);
      }
      if (message.length > 32_000) {
        throw new LingGoHttpError('BAD_REQUEST', '消息内容超出长度限制', 400);
      }

      const rawConvId = body.conversationId;
      const conversationId =
        rawConvId === undefined || rawConvId === null
          ? undefined
          : parsePositiveInt(rawConvId, 'conversationId');

      const rawClientReqId =
        typeof body.clientRequestId === 'string' && body.clientRequestId.trim()
          ? body.clientRequestId.trim()
          : `creq_${crypto.randomBytes(12).toString('hex')}`;
      if (rawClientReqId.length > 128) {
        throw new LingGoHttpError('BAD_REQUEST', 'clientRequestId 长度超限', 400);
      }

      const lastPath =
        typeof body.lastPath === 'string' && body.lastPath.trim()
          ? body.lastPath.trim().slice(0, 255)
          : '/';

      const scoped = store.forContext(ctx);
      const runId = `run_${crypto.randomBytes(8).toString('hex')}`;
      const requestFingerprint = crypto
        .createHash('sha256')
        .update(JSON.stringify({ conversationId: conversationId ?? null, message }))
        .digest('hex');

      // 如果存储实现了 Phase 2 beginChatRun/finishChatRun，走完整的并发占用 + 去重 + run-manager 路径
      if (scoped.beginChatRun && scoped.finishChatRun) {
        let historyMessages: Awaited<ReturnType<typeof scoped.getConversationDetail>> = null;
        if (conversationId !== undefined) {
          historyMessages = await scoped.getConversationDetail(conversationId);
          if (!historyMessages) {
            throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
          }
        }

        const begun = await scoped.beginChatRun({
          conversationId,
          title: historyMessages?.conversation.title ?? message.slice(0, 36),
          lastPath,
          runId,
          clientRequestId: rawClientReqId,
          requestFingerprint,
          userContent: message,
        });

        // 命中同键同内容去重：若进程内仍在运行/可回放则直接附着该流，否则返回原运行标识
        if (begun.deduped) {
          const existingActive = getActiveRun(begun.conversationId, ctx.actor.sub, ctx.scopeId, {
            includeRecentlyFinished: true,
          });
          if (existingActive && existingActive.runId === begun.runId) {
            const resp = createRunNdjsonResponse(existingActive, request.signal);
            resp.headers.set('x-linggo-request-id', requestId);
            resp.headers.set('x-linggo-deduped', '1');
            return resp;
          }
          return Response.json(
            {
              ok: true,
              deduped: true,
              requestId,
              conversationId: begun.conversationId,
              runId: begun.runId,
              runStatus: begun.runStatus,
              streamUrl: `/api/linggo/conversations/${begun.conversationId}/stream`,
            },
            { status: 200, headers: { 'x-linggo-request-id': requestId, 'x-linggo-deduped': '1' } }
          );
        }

        const activeRun = createActiveRun({
          runId: begun.runId,
          conversationId: begun.conversationId,
          ownerSub: ctx.actor.sub,
          siteId: ctx.scopeId,
          userMessageId: begun.userMessageId,
        });

        emitRunEvent(activeRun, {
          type: 'meta',
          conversationId: begun.conversationId,
          title: begun.title,
          userMessageId: begun.userMessageId,
          runId: begun.runId,
        });
        if (begun.cancelledPendingActionIds.length > 0) {
          emitRunEvent(activeRun, {
            type: 'cancelled_pending',
            cancelledActionIds: begun.cancelledPendingActionIds,
          });
        }

        const finishChatRun = scoped.finishChatRun.bind(scoped);

        // 后台异步驱动生成与落库，浏览器断线只解除订阅不中止任务
        void (async () => {
          try {
            const executeWriteTool = async (params: {
              toolName: string;
              args: Record<string, unknown>;
              toolCallId?: string;
            }) => {
              const tool = toolMap.get(params.toolName);
              if (!tool || tool.risk !== 'write') {
                throw new LingGoHttpError('BAD_REQUEST', `未注册普通写工具：${params.toolName}`, 400);
              }
              const targetRef = tool.resolveTargetRef?.(params.args) ?? null;
              await assertPermission(ctx, 'agent:tool:execute', {
                toolName: tool.name,
                targetRef: targetRef ?? undefined,
              });
              const bizOpKey = validateBizOpKey(tool.buildBizOpKey?.(params.args, ctx));
              const operationId = `op_${crypto.randomBytes(10).toString('hex')}`;
              if (!scoped.claimWriteToolExecution || !scoped.completeToolExecution) {
                throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储不支持工具执行审计', 503);
              }
              await scoped.claimWriteToolExecution({
                conversationId: begun.conversationId,
                runId: begun.runId,
                toolCallId: params.toolCallId ?? null,
                operationId,
                toolName: tool.name,
                targetRef,
                bizOpKey,
                requestId,
              });
              try {
                const outcome = await tool.execute(params.args, {
                  ctx,
                  conversationId: begun.conversationId,
                  runId: begun.runId,
                  operationId,
                  bizOpKey,
                  signal: activeRun.abortController.signal,
                });
                await scoped.completeToolExecution({
                  operationId,
                  status: outcome.outcome,
                  receiptId: outcome.outcome === 'succeeded' ? outcome.receiptId ?? null : null,
                  sanitizedError: outcome.outcome !== 'succeeded' ? outcome.message : null,
                });
                return { ...outcome, operationId };
              } catch (toolErr) {
                const msg = toolErr instanceof Error ? toolErr.message.slice(0, 300) : '外部调用异常中断';
                await scoped.completeToolExecution({
                  operationId,
                  status: 'interrupted',
                  sanitizedError: msg,
                });
                return { outcome: 'interrupted' as const, message: msg, operationId };
              }
            };

            const reply = await options.generateReply({
              ctx,
              conversationId: begun.conversationId,
              runId: begun.runId,
              history: historyMessages?.messages ?? [],
              userContent: message,
              signal: activeRun.abortController.signal,
              onTextDelta(delta) {
                if (delta) emitRunEvent(activeRun, { type: 'text_delta', delta });
              },
              executeWriteTool,
            });

            if (activeRun.abortController.signal.aborted) {
              await finishChatRun({
                conversationId: begun.conversationId,
                runId: begun.runId,
                status: 'aborted',
                assistantContent: reply.content || undefined,
                model: reply.model ?? null,
                usage: reply.usage ?? null,
              });
              emitRunEvent(activeRun, { type: 'error', code: 'ABORTED', message: '已停止生成' });
              finishRun(activeRun, 'aborted');
              return;
            }

            const finished = await finishChatRun({
              conversationId: begun.conversationId,
              runId: begun.runId,
              status: 'completed',
              assistantContent: reply.content,
              pendingActions: reply.pendingActions,
              model: reply.model ?? null,
              usage: reply.usage ?? null,
            });

            for (const pa of finished.pendingActions) {
              emitRunEvent(activeRun, { type: 'pending_action', action: pa });
            }
            if (finished.assistantMessage) {
              emitRunEvent(activeRun, {
                type: 'done',
                assistantMessage: finished.assistantMessage,
                draftWritten: false,
                runStats: reply.usage ?? undefined,
              });
            }
            finishRun(activeRun, 'completed');
          } catch (err) {
            const aborted = activeRun.abortController.signal.aborted;
            const code = aborted
              ? 'ABORTED'
              : err instanceof LingGoHttpError
                ? err.code
                : 'INTERNAL_ERROR';
            const msg = aborted
              ? '已停止生成'
              : err instanceof LingGoHttpError
                ? err.message
                : '对话生成或落库失败，请稍后重试';
            try {
              await finishChatRun({
                conversationId: begun.conversationId,
                runId: begun.runId,
                status: aborted ? 'aborted' : 'failed',
              });
            } catch {
              // ignore release error
            }
            emitRunEvent(activeRun, { type: 'error', code, message: msg });
            finishRun(activeRun, aborted ? 'aborted' : 'error');
          }
        })();

        const resp = createRunNdjsonResponse(activeRun, request.signal);
        resp.headers.set('x-linggo-request-id', requestId);
        resp.headers.set('x-linggo-run-id', begun.runId);
        return resp;
      }

      // 兼容 Phase 1 精简存储（仅实现 saveTextChatTurn）
      let history: Awaited<ReturnType<typeof scoped.getConversationDetail>> = null;
      if (conversationId !== undefined) {
        history = await scoped.getConversationDetail(conversationId);
        if (!history) {
          throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
        }
      }

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (event: AgentStreamEvent) => {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          };
          try {
            const reply = await options.generateReply({
              ctx,
              conversationId: conversationId ?? 0,
              runId,
              history: history?.messages ?? [],
              userContent: message,
              signal: request.signal,
              onTextDelta(delta) {
                if (delta) emit({ type: 'text_delta', delta });
              },
            });
            const saved = await scoped.saveTextChatTurn({
              conversationId,
              title: history?.conversation.title ?? message.slice(0, 36),
              lastPath,
              runId,
              clientRequestId: rawClientReqId,
              requestFingerprint,
              userContent: message,
              assistantContent: reply.content,
              model: reply.model ?? null,
              usage: reply.usage ?? null,
            });
            emit({
              type: 'meta',
              conversationId: saved.conversationId,
              title: saved.title,
              userMessageId: saved.userMessageId,
            });
            emit({
              type: 'done',
              assistantMessage: saved.assistantMessage,
              draftWritten: false,
              runStats: reply.usage ?? undefined,
            });
          } catch (err) {
            const code = err instanceof LingGoHttpError ? err.code : 'INTERNAL_ERROR';
            const msg = err instanceof LingGoHttpError ? err.message : '对话生成或落库失败';
            emit({ type: 'error', code, message: msg });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
          'x-linggo-request-id': requestId,
        },
      });
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { POST };
}

/**
 * R04: /api/linggo/conversations/[id]/stream (GET)
 * 校验本人归属后，若有运行中或 60 秒内完成的回放则输出 NDJSON；否则返回 204。
 */
export function createConversationStreamHandler(options: ConversationDetailHandlersOptions) {
  async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveInt(resolvedParams?.id, 'conversationId');

      const scoped = store.forContext(ctx);
      const detail = await scoped.getConversationDetail(conversationId);
      if (!detail) {
        throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权访问', 404);
      }

      const activeRun = getActiveRun(conversationId, ctx.actor.sub, ctx.scopeId, {
        includeRecentlyFinished: true,
      });
      if (!activeRun) {
        return new Response(null, {
          status: 204,
          headers: { 'x-linggo-request-id': requestId },
        });
      }

      const resp = createRunNdjsonResponse(activeRun, request.signal);
      resp.headers.set('x-linggo-request-id', requestId);
      resp.headers.set('x-linggo-run-id', activeRun.runId);
      return resp;
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET };
}

/**
 * R05: /api/linggo/conversations/[id]/stop (POST)
 * 仅本人；校验可选 runId（旧页面不能停止新一轮）；重复停止幂等无副作用。
 */
export function createConversationStopHandler(options: ConversationDetailHandlersOptions) {
  async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveInt(resolvedParams?.id, 'conversationId');

      const scoped = store.forContext(ctx);
      const detail = await scoped.getConversationDetail(conversationId);
      if (!detail) {
        throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权访问', 404);
      }

      const expectedRunId =
        typeof body.runId === 'string' && body.runId.trim() ? body.runId.trim() : undefined;
      const stopped = abortActiveRun(conversationId, ctx.actor.sub, ctx.scopeId, expectedRunId);

      return Response.json(
        { ok: true, requestId, conversationId, stopped },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { POST };
}

/**
 * R06: /api/linggo/conversations/[id]/rewind (POST)
 * 仅撤回当前会话中属于该会话的用户消息及后续上下文；运行或执行中返回 409；不删 Run 与 ToolExecution。
 */
export function createConversationRewindHandler(options: ConversationDetailHandlersOptions) {
  async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:chat');
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveInt(resolvedParams?.id, 'conversationId');
      const messageId = parsePositiveInt(body.messageId, 'messageId');

      const scoped = store.forContext(ctx);
      if (!scoped.rewindConversation) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现撤回能力', 503);
      }

      const rewound = await scoped.rewindConversation(conversationId, messageId);
      if (!rewound) {
        throw new LingGoHttpError('NOT_FOUND', '目标用户消息不存在或无权撤回', 404);
      }

      clearActiveRun(conversationId);

      return Response.json(
        {
          ok: true,
          requestId,
          conversationId,
          restoredContent: rewound.restoredContent,
          restoredAttachments: rewound.restoredAttachments,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { POST };
}
