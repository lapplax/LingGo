import { validateBizOpKey } from './biz-key';
import { LingGoHttpError, toErrorJsonResponse } from './errors';
import { parsePositiveIntParam } from './guards';
import { composeExecutionMiddlewares } from './middleware';
import {
  assertPermission,
  assertStoreAvailable,
  createRequestId,
  readOptionalJsonBody,
  resolveRequestContext,
} from './request';
import type {
  LingGoAuditCallback,
  LingGoContextResolver,
  LingGoExecutionMiddleware,
  LingGoProductionStore,
  LingGoToolDefinition,
  LingGoToolMiddlewareContext,
} from './types';

export interface ConfirmHandlerOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  tools: LingGoToolDefinition<TExtras>[];
  middlewares?: LingGoExecutionMiddleware<TExtras>[];
  onAuditEvent?: LingGoAuditCallback;
}

const RESERVED_CONFIRM_RESPONSE_KEYS = new Set([
  'ok',
  'requestId',
  'operationId',
  'outcome',
  'action',
]);

function resolveConfirmDecision(body: Record<string, unknown>): 'confirm' | 'cancel' {
  const hasAction = body.action !== undefined && body.action !== null && body.action !== '';
  const hasDecision =
    body.decision !== undefined && body.decision !== null && body.decision !== '';

  const normalizedAction =
    body.action === 'confirm' || body.action === 'cancel' ? body.action : null;
  const normalizedDecision =
    body.decision === 'confirm' || body.decision === 'cancel' ? body.decision : null;

  if (hasAction && !normalizedAction) {
    throw new LingGoHttpError('BAD_REQUEST', 'action 必须是 confirm 或 cancel', 400);
  }
  if (hasDecision && !normalizedDecision) {
    throw new LingGoHttpError('BAD_REQUEST', 'decision 必须是 confirm 或 cancel', 400);
  }
  if (normalizedAction && normalizedDecision && normalizedAction !== normalizedDecision) {
    throw new LingGoHttpError('BAD_REQUEST', 'action 与 decision 取值不一致', 400);
  }

  const resolved = normalizedDecision ?? normalizedAction;
  if (!resolved) {
    throw new LingGoHttpError('BAD_REQUEST', 'decision 或 action 必须是 confirm 或 cancel', 400);
  }
  return resolved;
}

function mergeExtraReceipt(
  basePayload: Record<string, unknown>,
  extraReceipt: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...basePayload };
  for (const [key, val] of Object.entries(extraReceipt)) {
    if (RESERVED_CONFIRM_RESPONSE_KEYS.has(key)) continue;
    out[key] = val;
  }
  return out;
}

/**
 * R07: /api/linggo/confirm (POST)
 * - 兼容 { decision: 'confirm' | 'cancel' } 与 { action: 'confirm' | 'cancel' }
 * - 支持通过 middlewares 在 claimPendingAction 之前拦截（如归档锁 / DeviceGuard）及在之后做工具结果回环
 */
export function createConfirmHandler<TExtras = Record<string, unknown>>(
  options: ConfirmHandlerOptions<TExtras>
) {
  const toolMap = new Map<string, LingGoToolDefinition<TExtras>>();
  for (const t of options.tools) {
    toolMap.set(t.name, t);
  }

  async function POST(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:use');
      const store = await assertStoreAvailable(options.store);

      const actionId = parsePositiveIntParam(body.actionId, 'actionId');
      const decision = resolveConfirmDecision(body);

      const scoped = store.forContext(ctx);
      if (
        !scoped.getPendingAction ||
        !scoped.cancelPendingAction ||
        !scoped.claimPendingAction ||
        !scoped.completeToolExecution
      ) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现高危确认能力', 503);
      }

      const pending = await scoped.getPendingAction(actionId);
      if (!pending) {
        throw new LingGoHttpError('NOT_FOUND', '待确认项不存在或无权操作', 404);
      }

      const mwCtx: LingGoToolMiddlewareContext<TExtras> = {
        kind: 'confirm',
        ctx,
        scoped,
        conversationId: pending.conversationId,
        runId: null,
        toolName: pending.toolName,
        args: pending.args,
        pendingAction: pending,
        decision,
        extraReceipt: {},
      };

      await composeExecutionMiddlewares(options.middlewares, mwCtx, async () => {
        if (decision === 'cancel') {
          const cancelled = await scoped.cancelPendingAction!(actionId);
          if (!cancelled) {
            throw new LingGoHttpError('CONFLICT', '待确认项当前状态不可取消', 409);
          }
          mwCtx.result = {
            outcome: 'cancelled',
            operationId: pending.operationId,
            action: cancelled,
          };
          return;
        }

        // confirm 路径：重新判权、校验有效期、目标版本与 bizOpKey
        if (pending.status !== 'pending') {
          throw new LingGoHttpError(
            'CONFLICT',
            `待确认项状态为 ${pending.status}，无法重复确认`,
            409
          );
        }
        if (pending.expiresAt.getTime() <= Date.now()) {
          throw new LingGoHttpError('CONFLICT', '待确认项已过期，请重新发起申请', 409);
        }

        const tool = toolMap.get(pending.toolName);
        if (!tool) {
          throw new LingGoHttpError('BAD_REQUEST', `工具 ${pending.toolName} 未启用或已下线`, 400);
        }

        const targetRef = pending.targetRef ?? tool.resolveTargetRef?.(pending.args) ?? null;
        await assertPermission(ctx, 'agent:tool:execute', {
          toolName: tool.name,
          targetRef: targetRef ?? undefined,
        });

        if (tool.verifyTargetVersion) {
          const versionOk = await tool.verifyTargetVersion(
            pending.args,
            pending.targetVersion,
            ctx
          );
          if (!versionOk) {
            throw new LingGoHttpError('CONFLICT', '目标对象已发生变化，请重新发起申请', 409);
          }
        }

        const bizOpKey = validateBizOpKey(tool.buildBizOpKey?.(pending.args, ctx));

        const claimed = await scoped.claimPendingAction!({
          actionId: pending.id,
          operationId: pending.operationId,
          toolName: tool.name,
          targetRef,
          bizOpKey,
          requestId,
        });

        let outcome;
        try {
          outcome = await tool.execute(claimed.args, {
            ctx,
            conversationId: claimed.conversationId,
            runId: null,
            operationId: claimed.operationId,
            bizOpKey,
            signal: request.signal,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message.slice(0, 300) : '执行中断，结果尚未确认';
          outcome = { outcome: 'interrupted' as const, message: msg };
        }

        const pendingActionStatus =
          outcome.outcome === 'succeeded'
            ? 'confirmed'
            : outcome.outcome === 'failed'
              ? 'failed'
              : 'interrupted';

        const updated = await scoped.completeToolExecution!({
          operationId: claimed.operationId,
          status: outcome.outcome,
          receiptId: outcome.outcome === 'succeeded' ? outcome.receiptId ?? null : null,
          sanitizedError: outcome.outcome !== 'succeeded' ? outcome.message : null,
          pendingActionId: claimed.id,
          pendingActionStatus,
          resultSummary: outcome.outcome === 'succeeded' ? outcome.summary : null,
          errorMessage:
            outcome.outcome === 'interrupted'
              ? `执行结果尚未确认，请先核对业务系统中的实际状态（操作编号：${claimed.operationId}）`
              : outcome.outcome === 'failed'
                ? outcome.message
                : null,
        });

        await options.onAuditEvent?.({
          actorSub: ctx.actor.sub,
          scopeId: ctx.scopeId,
          event: `tool.confirm.${outcome.outcome}`,
          requestId,
          at: new Date().toISOString(),
          summary: {
            actionId: claimed.id,
            operationId: claimed.operationId,
            toolName: tool.name,
            targetRef,
          },
        });

        mwCtx.result = {
          outcome: outcome.outcome,
          operationId: claimed.operationId,
          receiptId: outcome.outcome === 'succeeded' ? outcome.receiptId ?? null : null,
          summary: outcome.outcome === 'succeeded' ? outcome.summary : null,
          errorMessage: outcome.outcome !== 'succeeded' ? outcome.message : null,
          action: updated,
        };
      });

      if (decision === 'cancel') {
        const payload = mergeExtraReceipt(
          {
            ok: true,
            requestId,
            outcome: 'cancelled',
            action: mwCtx.result?.action ?? null,
          },
          mwCtx.extraReceipt
        );
        return Response.json(payload, { headers: { 'x-linggo-request-id': requestId } });
      }

      const finalOutcome = mwCtx.result?.outcome ?? 'interrupted';
      const payload = mergeExtraReceipt(
        {
          ok: finalOutcome === 'succeeded',
          requestId,
          operationId: mwCtx.result?.operationId ?? pending.operationId,
          outcome: finalOutcome,
          action: mwCtx.result?.action ?? null,
        },
        mwCtx.extraReceipt
      );

      return Response.json(payload, {
        status: finalOutcome === 'succeeded' ? 200 : finalOutcome === 'failed' ? 422 : 502,
        headers: { 'x-linggo-request-id': requestId },
      });
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { POST };
}
