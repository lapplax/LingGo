import { validateBizOpKey } from './biz-key';
import { LingGoHttpError, toErrorJsonResponse } from './errors';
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
  LingGoProductionStore,
  LingGoToolDefinition,
} from './types';

function parsePositiveInt(raw: unknown, fieldName: string): number {
  const num = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof num !== 'number' || !Number.isSafeInteger(num) || num <= 0) {
    throw new LingGoHttpError('BAD_REQUEST', `${fieldName} 必须是正整数`, 400);
  }
  return num;
}

export interface ConfirmHandlerOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  tools: LingGoToolDefinition[];
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R07: /api/linggo/confirm (POST)
 * - action="cancel": 本人可取消自己处于 pending 状态的卡片
 * - action="confirm": 重新校验工具与对象权限、目标版本、有效期与 bizOpKey，
 *   通过原子认领 + MySQL 生成列唯一索引防重，仅使用服务端已保存参数执行。
 */
export function createConfirmHandler(options: ConfirmHandlerOptions) {
  const toolMap = new Map<string, LingGoToolDefinition>();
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

      const actionId = parsePositiveInt(body.actionId, 'actionId');
      const decision = body.action === 'cancel' ? 'cancel' : body.action === 'confirm' ? 'confirm' : null;
      if (!decision) {
        throw new LingGoHttpError('BAD_REQUEST', 'action 必须是 confirm 或 cancel', 400);
      }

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

      if (decision === 'cancel') {
        const cancelled = await scoped.cancelPendingAction(actionId);
        if (!cancelled) {
          throw new LingGoHttpError('CONFLICT', '待确认项当前状态不可取消', 409);
        }
        return Response.json(
          { ok: true, requestId, action: cancelled },
          { headers: { 'x-linggo-request-id': requestId } }
        );
      }

      // confirm 路径：重新判权、校验有效期、目标版本与 bizOpKey
      if (pending.status !== 'pending') {
        throw new LingGoHttpError('CONFLICT', `待确认项状态为 ${pending.status}，无法重复确认`, 409);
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

      // 原子认领：锁定会话 -> 条件更新 pending -> executing -> 写入 ToolExecution(running)（撞唯一索引直接 409 回滚）
      const claimed = await scoped.claimPendingAction({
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

      const updated = await scoped.completeToolExecution({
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

      return Response.json(
        {
          ok: outcome.outcome === 'succeeded',
          requestId,
          operationId: claimed.operationId,
          outcome: outcome.outcome,
          action: updated,
        },
        {
          status: outcome.outcome === 'succeeded' ? 200 : outcome.outcome === 'failed' ? 422 : 502,
          headers: { 'x-linggo-request-id': requestId },
        }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { POST };
}
