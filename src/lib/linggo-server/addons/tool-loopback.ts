import type {
  LingGoExecutionMiddleware,
  LingGoToolMiddlewareContext,
} from '../types';

export interface ToolLoopbackMiddlewareOptions<TExtras = Record<string, unknown>> {
  includeCancel?: boolean;
  formatContent?: (mwCtx: LingGoToolMiddlewareContext<TExtras>) => string;
}

function defaultFormatLoopbackContent<TExtras>(
  mwCtx: LingGoToolMiddlewareContext<TExtras>
): string {
  const result = mwCtx.result;
  if (!result) return '';
  if (result.outcome === 'cancelled') {
    return JSON.stringify({
      ok: false,
      cancelled: true,
      toolName: mwCtx.toolName,
      message: `用户已取消高危操作 ${mwCtx.toolName}`,
    });
  }
  if (result.outcome === 'succeeded') {
    return JSON.stringify({
      ok: true,
      toolName: mwCtx.toolName,
      operationId: result.operationId ?? mwCtx.pendingAction?.operationId ?? null,
      receiptId: result.receiptId ?? null,
      summary: result.summary ?? '已确认执行成功',
    });
  }
  return JSON.stringify({
    ok: false,
    outcome: result.outcome,
    toolName: mwCtx.toolName,
    operationId: result.operationId ?? mwCtx.pendingAction?.operationId ?? null,
    error: result.errorMessage ?? '确认执行未成功',
  });
}

/**
 * 官方可选 Addon：高危确认执行后将结果作为 role="tool" 消息回环写入会话，
 * 使下一轮对话的 LLM 上下文能直接读取真实确认结果与回执。
 */
export function createToolLoopbackMiddleware<TExtras = Record<string, unknown>>(
  options?: ToolLoopbackMiddlewareOptions<TExtras>
): LingGoExecutionMiddleware<TExtras> {
  return async (mwCtx, next) => {
    await next();
    if (mwCtx.kind !== 'confirm') return;
    if (!mwCtx.result || !mwCtx.scoped.appendMessage) return;
    if (mwCtx.result.outcome === 'cancelled' && !options?.includeCancel) return;

    const callId = mwCtx.pendingAction?.callId ?? null;
    const content = options?.formatContent
      ? options.formatContent(mwCtx)
      : defaultFormatLoopbackContent(mwCtx);
    if (!content) return;

    await mwCtx.scoped.appendMessage({
      conversationId: mwCtx.conversationId,
      runId: mwCtx.runId,
      role: 'tool',
      callId,
      content,
      meta: {
        loopback: true,
        toolName: mwCtx.toolName,
        outcome: mwCtx.result.outcome,
        operationId: mwCtx.result.operationId ?? mwCtx.pendingAction?.operationId ?? null,
      },
    });
  };
}
