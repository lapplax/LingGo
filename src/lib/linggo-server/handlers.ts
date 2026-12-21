import crypto from 'node:crypto';
import type { AgentStreamEvent } from '../linggo-core/types';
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
  LingGoContextResolver,
  LingGoModelStatusProvider,
  LingGoProductionStore,
  LingGoTextReplyGenerator,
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
}

/**
 * R02 (Phase 1 Read): /api/linggo/conversations/[id] (GET)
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

  return { GET };
}

export interface ChatHandlerOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  generateReply: LingGoTextReplyGenerator;
}

/**
 * R03 (Phase 1 Text Chat): /api/linggo/chat (POST)
 * 在输出首字节前完成鉴权、工作区校验、数据库可用性检查与目标会话归属校验。
 */
export function createChatHandler(options: ChatHandlerOptions) {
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
      let history: Awaited<ReturnType<typeof scoped.getConversationDetail>> = null;
      if (conversationId !== undefined) {
        history = await scoped.getConversationDetail(conversationId);
        if (!history) {
          throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
        }
      }

      const runId = `run_${crypto.randomBytes(8).toString('hex')}`;
      const requestFingerprint = crypto
        .createHash('sha256')
        .update(JSON.stringify({ conversationId: conversationId ?? null, message }))
        .digest('hex');

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (event: AgentStreamEvent) => {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          };

          try {
            const reply = await options.generateReply({
              ctx,
              conversationId: conversationId ?? null,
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
            const code =
              err instanceof LingGoHttpError ? err.code : 'INTERNAL_ERROR';
            const msg =
              err instanceof LingGoHttpError
                ? err.message
                : '对话生成或落库失败，请稍后重试';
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
