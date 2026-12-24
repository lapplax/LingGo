import { abortActiveRun } from '../linggo-core/run-manager';
import { LingGoHttpError, toErrorJsonResponse } from './errors';
import {
  guardConversationStream,
  guardDeleteConversation,
  guardRewindConversation,
  parsePositiveIntParam,
  runGuardedChatTurn,
} from './guards';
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
  LingGoExecutionMiddleware,
  LingGoModelStatusProvider,
  LingGoProductionStore,
  LingGoTextReplyGenerator,
  LingGoToolDefinition,
} from './types';

export interface ConversationsHandlersOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  getModelStatus?: LingGoModelStatusProvider<TExtras>;
}

/**
 * R01: /api/linggo/conversations (GET, POST)
 */
export function createConversationsHandlers<TExtras = Record<string, unknown>>(
  options: ConversationsHandlersOptions<TExtras>
) {
  async function GET(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const url = new URL(request.url);
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit ? Math.min(parsePositiveIntParam(rawLimit, 'limit'), 100) : 30;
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

export interface ConversationDetailHandlersOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R02: /api/linggo/conversations/[id] (GET, DELETE)
 */
export function createConversationDetailHandlers<TExtras = Record<string, unknown>>(
  options: ConversationDetailHandlersOptions<TExtras>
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
      const conversationId = parsePositiveIntParam(resolvedParams?.id, 'conversationId');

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
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveIntParam(resolvedParams?.id, 'conversationId');

      await guardDeleteConversation({
        ctx,
        store,
        conversationId,
        onAuditEvent: options.onAuditEvent,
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

export interface ChatHandlerOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  generateReply: LingGoTextReplyGenerator<TExtras>;
  tools?: LingGoToolDefinition<TExtras>[];
  middlewares?: LingGoExecutionMiddleware<TExtras>[];
  routePrefix?: string;
  maxHistoryTurns?: number;
}

/**
 * R03: /api/linggo/chat (POST)
 */
export function createChatHandler<TExtras = Record<string, unknown>>(
  options: ChatHandlerOptions<TExtras>
) {
  async function POST(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      if (typeof body.requestId === 'string' && body.requestId.trim()) {
        requestId = body.requestId.trim();
      }
      const result = await runGuardedChatTurn({
        request,
        body,
        resolveContext: options.resolveContext,
        store: options.store,
        generateReply: options.generateReply,
        tools: options.tools,
        middlewares: options.middlewares,
        routePrefix: options.routePrefix,
        maxHistoryTurns: options.maxHistoryTurns,
      });
      requestId = result.requestId;
      return result.response;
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
export function createConversationStreamHandler<TExtras = Record<string, unknown>>(
  options: ConversationDetailHandlersOptions<TExtras>
) {
  async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const resolvedParams = await context.params;
      const conversationId = parsePositiveIntParam(resolvedParams?.id, 'conversationId');
      const result = await guardConversationStream({
        request,
        conversationId,
        resolveContext: options.resolveContext,
        store: options.store,
      });
      requestId = result.requestId;
      return result.response;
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
export function createConversationStopHandler<TExtras = Record<string, unknown>>(
  options: ConversationDetailHandlersOptions<TExtras>
) {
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
      const conversationId = parsePositiveIntParam(resolvedParams?.id, 'conversationId');

      const scoped = store.forContext(ctx);
      const exists = scoped.conversationExists
        ? await scoped.conversationExists(conversationId)
        : Boolean(await scoped.getConversationDetail(conversationId));
      if (!exists) {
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
export function createConversationRewindHandler<TExtras = Record<string, unknown>>(
  options: ConversationDetailHandlersOptions<TExtras>
) {
  async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      const store = await assertStoreAvailable(options.store);

      const resolvedParams = await context.params;
      const conversationId = parsePositiveIntParam(resolvedParams?.id, 'conversationId');
      const messageId = parsePositiveIntParam(body.messageId, 'messageId');

      const rewound = await guardRewindConversation({
        ctx,
        store,
        conversationId,
        messageId,
      });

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
