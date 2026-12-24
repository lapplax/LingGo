import crypto from 'node:crypto';
import {
  clearActiveRun,
  createActiveRun,
  createRunNdjsonResponse,
  emitCustomRunEvent,
  emitRunEvent,
  finishRun,
  getActiveRun,
} from '../linggo-core/run-manager';
import type { AgentAttachment, AgentStreamEvent } from '../linggo-core/types';
import { validateBizOpKey } from './biz-key';
import { LingGoHttpError } from './errors';
import { composeExecutionMiddlewares } from './middleware';
import {
  assertPermission,
  assertStoreAvailable,
  readOptionalJsonBody,
  resolveRequestContext,
} from './request';
import type {
  LingGoAuditCallback,
  LingGoContextResolver,
  LingGoExecutionMiddleware,
  LingGoProductionStore,
  LingGoRequestContext,
  LingGoTextReplyGenerator,
  LingGoToolDefinition,
  LingGoToolMiddlewareContext,
} from './types';

export function parsePositiveIntParam(raw: unknown, fieldName: string): number {
  const num = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof num !== 'number' || !Number.isSafeInteger(num) || num <= 0) {
    throw new LingGoHttpError('BAD_REQUEST', `${fieldName} 必须是正整数`, 400);
  }
  return num;
}

function normalizeAttachments(raw: unknown): AgentAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: AgentAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const filename = typeof rec.filename === 'string' ? rec.filename.trim() : '';
    const contentType =
      typeof rec.contentType === 'string' ? rec.contentType.trim() : 'application/octet-stream';
    const size = typeof rec.size === 'number' && Number.isFinite(rec.size) ? rec.size : 0;
    if (!filename) continue;
    out.push({
      ...(typeof rec.kind === 'string' &&
      (rec.kind === 'image' || rec.kind === 'video' || rec.kind === 'document' || rec.kind === 'font')
        ? { kind: rec.kind }
        : {}),
      filename,
      ...(typeof rec.url === 'string' && rec.url.trim() ? { url: rec.url.trim() } : {}),
      contentType,
      size,
      ...(typeof rec.extractedText === 'string' ? { extractedText: rec.extractedText } : {}),
      ...(typeof rec.truncated === 'boolean' ? { truncated: rec.truncated } : {}),
      ...(typeof rec.summary === 'string' ? { summary: rec.summary } : {}),
    });
  }
  return out;
}

function normalizePageContext(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

export interface ParsedChatRequestPayload {
  message: string;
  attachments: AgentAttachment[];
  pageContext: Record<string, unknown> | null;
  conversationId?: number;
  clientRequestId: string;
  lastPath: string;
}

export function parseChatRequestPayload(body: Record<string, unknown>): ParsedChatRequestPayload {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const attachments = normalizeAttachments(body.attachments);
  const pageContext = normalizePageContext(body.pageContext);

  if (!message && attachments.length === 0) {
    throw new LingGoHttpError('BAD_REQUEST', '消息内容不能为空', 400);
  }
  if (message.length > 32_000) {
    throw new LingGoHttpError('BAD_REQUEST', '消息内容超出长度限制', 400);
  }

  const rawConvId = body.conversationId;
  const conversationId =
    rawConvId === undefined || rawConvId === null
      ? undefined
      : parsePositiveIntParam(rawConvId, 'conversationId');

  const clientRequestId =
    typeof body.clientRequestId === 'string' && body.clientRequestId.trim()
      ? body.clientRequestId.trim()
      : `creq_${crypto.randomBytes(12).toString('hex')}`;
  if (clientRequestId.length > 128) {
    throw new LingGoHttpError('BAD_REQUEST', 'clientRequestId 长度超限', 400);
  }

  const lastPath =
    typeof body.lastPath === 'string' && body.lastPath.trim()
      ? body.lastPath.trim().slice(0, 255)
      : '/';

  return {
    message,
    attachments,
    pageContext,
    conversationId,
    clientRequestId,
    lastPath,
  };
}

export function computeChatRequestFingerprint(params: {
  conversationId?: number;
  message: string;
  attachments?: AgentAttachment[];
}): string {
  const attachmentDigest = (params.attachments ?? []).map((a) => ({
    kind: a.kind ?? null,
    filename: a.filename,
    url: a.url ?? null,
    size: a.size,
  }));
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        conversationId: params.conversationId ?? null,
        message: params.message,
        ...(attachmentDigest.length > 0 ? { attachments: attachmentDigest } : {}),
      })
    )
    .digest('hex');
}

export interface RunGuardedChatTurnOptions<TExtras = Record<string, unknown>> {
  request: Request;
  body?: Record<string, unknown>;
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  generateReply: LingGoTextReplyGenerator<TExtras>;
  tools?: LingGoToolDefinition<TExtras>[];
  middlewares?: LingGoExecutionMiddleware<TExtras>[];
  routePrefix?: string;
  maxHistoryTurns?: number;
}

export async function runGuardedChatTurn<TExtras = Record<string, unknown>>(
  options: RunGuardedChatTurnOptions<TExtras>
): Promise<{ response: Response; requestId: string }> {
  const body = options.body ?? (await readOptionalJsonBody(options.request));
  const ctx = await resolveRequestContext(options.request, options.resolveContext, body);
  const requestId = ctx.requestId;
  await assertPermission(ctx, 'agent:chat');
  const store = await assertStoreAvailable(options.store);

  const parsed = parseChatRequestPayload(body);
  const scoped = store.forContext(ctx);
  const runId = `run_${crypto.randomBytes(8).toString('hex')}`;
  const requestFingerprint = computeChatRequestFingerprint({
    conversationId: parsed.conversationId,
    message: parsed.message,
    attachments: parsed.attachments,
  });

  const routePrefix = (options.routePrefix || '/api/linggo').replace(/\/+$/, '');
  const toolMap = new Map<string, LingGoToolDefinition<TExtras>>();
  for (const t of options.tools ?? []) {
    toolMap.set(t.name, t);
  }

  // Phase 2+ 生产路径：并发锁、幂等去重、run-manager 断线重连
  if (scoped.beginChatRun && scoped.finishChatRun) {
    let historyMessages: Awaited<ReturnType<typeof scoped.getConversationDetail>> = null;
    let recentMessages = undefined as Awaited<ReturnType<NonNullable<typeof scoped.getRecentMessages>>> | undefined;
    let convTitle: string | undefined;

    if (parsed.conversationId !== undefined) {
      if (scoped.getRecentMessages && options.maxHistoryTurns) {
        const exists = scoped.conversationExists
          ? await scoped.conversationExists(parsed.conversationId)
          : Boolean(await scoped.getConversationDetail(parsed.conversationId));
        if (!exists) {
          throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
        }
        recentMessages = await scoped.getRecentMessages(
          parsed.conversationId,
          options.maxHistoryTurns
        );
      } else {
        historyMessages = await scoped.getConversationDetail(parsed.conversationId);
        if (!historyMessages) {
          throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
        }
        convTitle = historyMessages.conversation.title;
      }
    }

    const begun = await scoped.beginChatRun({
      conversationId: parsed.conversationId,
      title:
        convTitle ??
        (parsed.message.slice(0, 36) || parsed.attachments[0]?.filename || '新对话'),
      lastPath: parsed.lastPath,
      runId,
      clientRequestId: parsed.clientRequestId,
      requestFingerprint,
      userContent: parsed.message,
      attachments: parsed.attachments.length > 0 ? parsed.attachments : undefined,
      pageContext: parsed.pageContext,
    });

    if (begun.deduped) {
      const existingActive = getActiveRun(begun.conversationId, ctx.actor.sub, ctx.scopeId, {
        includeRecentlyFinished: true,
      });
      if (existingActive && existingActive.runId === begun.runId) {
        const resp = createRunNdjsonResponse(existingActive, options.request.signal);
        resp.headers.set('x-linggo-request-id', requestId);
        resp.headers.set('x-linggo-deduped', '1');
        return { response: resp, requestId };
      }
      return {
        response: Response.json(
          {
            ok: true,
            deduped: true,
            requestId,
            conversationId: begun.conversationId,
            runId: begun.runId,
            runStatus: begun.runStatus,
            streamUrl: `${routePrefix}/conversations/${begun.conversationId}/stream`,
          },
          { status: 200, headers: { 'x-linggo-request-id': requestId, 'x-linggo-deduped': '1' } }
        ),
        requestId,
      };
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

          const mwCtx: LingGoToolMiddlewareContext<TExtras> = {
            kind: 'write_tool',
            ctx,
            scoped,
            conversationId: begun.conversationId,
            runId: begun.runId,
            toolName: tool.name,
            args: params.args,
            extraReceipt: {},
          };

          let outcome: { outcome: 'succeeded'; receiptId?: string | null; summary: string } | { outcome: 'failed'; message: string } | { outcome: 'interrupted'; message: string } = {
            outcome: 'failed',
            message: '工具未执行',
          };

          await composeExecutionMiddlewares(options.middlewares, mwCtx, async () => {
            await scoped.claimWriteToolExecution!({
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
              outcome = await tool.execute(params.args, {
                ctx,
                conversationId: begun.conversationId,
                runId: begun.runId,
                operationId,
                bizOpKey,
                signal: activeRun.abortController.signal,
              });
              await scoped.completeToolExecution!({
                operationId,
                status: outcome.outcome,
                receiptId: outcome.outcome === 'succeeded' ? outcome.receiptId ?? null : null,
                sanitizedError: outcome.outcome !== 'succeeded' ? outcome.message : null,
              });
            } catch (toolErr) {
              const msg = toolErr instanceof Error ? toolErr.message.slice(0, 300) : '外部调用异常中断';
              outcome = { outcome: 'interrupted' as const, message: msg };
              await scoped.completeToolExecution!({
                operationId,
                status: 'interrupted',
                sanitizedError: msg,
              });
            }
            mwCtx.result = {
              outcome: outcome.outcome,
              operationId,
              receiptId: outcome.outcome === 'succeeded' ? outcome.receiptId ?? null : null,
              summary: outcome.outcome === 'succeeded' ? outcome.summary : null,
              errorMessage: outcome.outcome !== 'succeeded' ? outcome.message : null,
            };
          });

          return { ...outcome, operationId };
        };

        const reply = await options.generateReply({
          ctx,
          conversationId: begun.conversationId,
          runId: begun.runId,
          history: recentMessages ?? historyMessages?.messages ?? [],
          userContent: parsed.message,
          attachments: parsed.attachments.length > 0 ? parsed.attachments : undefined,
          pageContext: parsed.pageContext,
          signal: activeRun.abortController.signal,
          activeRun,
          emitEvent(event, payload) {
            emitCustomRunEvent(activeRun, event, payload);
          },
          onTextDelta(delta) {
            if (delta) emitRunEvent(activeRun, { type: 'text_delta', delta });
          },
          onThinkingDelta(delta) {
            if (delta) emitRunEvent(activeRun, { type: 'thinking_delta', delta });
          },
          onToolStart(params) {
            emitRunEvent(activeRun, { type: 'tool_start', ...params });
          },
          onToolResult(event) {
            emitRunEvent(activeRun, { type: 'tool_result', event });
          },
          executeWriteTool,
        });

        if (activeRun.abortController.signal.aborted) {
          await finishChatRun({
            conversationId: begun.conversationId,
            runId: begun.runId,
            status: 'aborted',
            assistantContent: reply.content || undefined,
            thinking: reply.thinking ?? null,
            functionCalls: reply.functionCalls,
            toolEvents: reply.toolEvents,
            meta: reply.meta ?? null,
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
          thinking: reply.thinking ?? null,
          functionCalls: reply.functionCalls,
          toolEvents: reply.toolEvents,
          meta: reply.meta ?? null,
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

    const resp = createRunNdjsonResponse(activeRun, options.request.signal);
    resp.headers.set('x-linggo-request-id', requestId);
    resp.headers.set('x-linggo-run-id', begun.runId);
    return { response: resp, requestId };
  }

  // 兼容 Phase 1 精简存储
  let history: Awaited<ReturnType<typeof scoped.getConversationDetail>> = null;
  if (parsed.conversationId !== undefined) {
    history = await scoped.getConversationDetail(parsed.conversationId);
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
          conversationId: parsed.conversationId ?? 0,
          runId,
          history: history?.messages ?? [],
          userContent: parsed.message,
          attachments: parsed.attachments.length > 0 ? parsed.attachments : undefined,
          pageContext: parsed.pageContext,
          signal: options.request.signal,
          emitEvent(event, payload) {
            emit({ type: 'custom', event, payload });
          },
          onTextDelta(delta) {
            if (delta) emit({ type: 'text_delta', delta });
          },
          onThinkingDelta(delta) {
            if (delta) emit({ type: 'thinking_delta', delta });
          },
          onToolStart(params) {
            emit({ type: 'tool_start', ...params });
          },
          onToolResult(event) {
            emit({ type: 'tool_result', event });
          },
        });
        const saved = await scoped.saveTextChatTurn({
          conversationId: parsed.conversationId,
          title:
            history?.conversation.title ??
            (parsed.message.slice(0, 36) || parsed.attachments[0]?.filename || '新对话'),
          lastPath: parsed.lastPath,
          runId,
          clientRequestId: parsed.clientRequestId,
          requestFingerprint,
          userContent: parsed.message,
          assistantContent: reply.content,
          attachments: parsed.attachments.length > 0 ? parsed.attachments : undefined,
          thinking: reply.thinking ?? null,
          functionCalls: reply.functionCalls,
          toolEvents: reply.toolEvents,
          meta: reply.meta ?? null,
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

  return {
    response: new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        'x-linggo-request-id': requestId,
      },
    }),
    requestId,
  };
}

export async function guardConversationStream<TExtras = Record<string, unknown>>(options: {
  request: Request;
  conversationId: number;
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
}): Promise<{ response: Response; requestId: string }> {
  const ctx = await resolveRequestContext(options.request, options.resolveContext);
  const requestId = ctx.requestId;
  await assertPermission(ctx, 'agent:use');
  const store = await assertStoreAvailable(options.store);

  const url = new URL(options.request.url);
  const rawAfterSeq = url.searchParams.get('afterSeq');
  const afterSeq =
    rawAfterSeq && /^\d+$/.test(rawAfterSeq) ? Number(rawAfterSeq) : undefined;

  // C3 内存快路径：若进程内存在匹配 ownerSub + scopeId 的活跃/刚完成运行，0 次数据库查询直接直通
  const activeRun = getActiveRun(options.conversationId, ctx.actor.sub, ctx.scopeId, {
    includeRecentlyFinished: true,
  });
  if (activeRun) {
    const resp = createRunNdjsonResponse(activeRun, options.request.signal, { afterSeq });
    resp.headers.set('x-linggo-request-id', requestId);
    resp.headers.set('x-linggo-run-id', activeRun.runId);
    return { response: resp, requestId };
  }

  // 未命中内存运行态时再做轻量归属校验，区分 404 与 204
  const scoped = store.forContext(ctx);
  const exists = scoped.conversationExists
    ? await scoped.conversationExists(options.conversationId)
    : Boolean(await scoped.getConversationDetail(options.conversationId));
  if (!exists) {
    throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权访问', 404);
  }

  return {
    response: new Response(null, {
      status: 204,
      headers: { 'x-linggo-request-id': requestId },
    }),
    requestId,
  };
}

export async function guardDeleteConversation<TExtras = Record<string, unknown>>(options: {
  ctx: LingGoRequestContext<TExtras>;
  store: LingGoProductionStore;
  conversationId: number;
  onAuditEvent?: LingGoAuditCallback;
}): Promise<void> {
  await assertPermission(options.ctx, 'agent:use');
  await assertPermission(options.ctx, 'agent:conversation:delete');
  const scoped = options.store.forContext(options.ctx);
  if (!scoped.deleteConversation) {
    throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现删除会话能力', 503);
  }
  const deleted = await scoped.deleteConversation(options.conversationId);
  if (!deleted) {
    throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权删除', 404);
  }
  clearActiveRun(options.conversationId);
  await options.onAuditEvent?.({
    actorSub: options.ctx.actor.sub,
    scopeId: options.ctx.scopeId,
    event: 'conversation.deleted',
    requestId: options.ctx.requestId,
    at: new Date().toISOString(),
    summary: { conversationId: options.conversationId },
  });
}

export async function guardRewindConversation<TExtras = Record<string, unknown>>(options: {
  ctx: LingGoRequestContext<TExtras>;
  store: LingGoProductionStore;
  conversationId: number;
  messageId: number;
}): Promise<{ restoredContent: string; restoredAttachments: AgentAttachment[] }> {
  await assertPermission(options.ctx, 'agent:chat');
  const scoped = options.store.forContext(options.ctx);
  if (!scoped.rewindConversation) {
    throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现撤回能力', 503);
  }
  const rewound = await scoped.rewindConversation(options.conversationId, options.messageId);
  if (!rewound) {
    throw new LingGoHttpError('NOT_FOUND', '目标用户消息不存在或无权撤回', 404);
  }
  clearActiveRun(options.conversationId);
  return rewound;
}

export async function recoverInterruptedRuns(store: LingGoProductionStore): Promise<{
  interruptedRuns: number;
  interruptedExecutions: number;
  interruptedActions: number;
}> {
  if (!store.recoverInterruptedOnStartup) {
    return { interruptedRuns: 0, interruptedExecutions: 0, interruptedActions: 0 };
  }
  return store.recoverInterruptedOnStartup();
}
