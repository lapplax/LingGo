import { toAgentMessageView } from '@linggo/core/history';
import type {
  AgentAttachment,
  AgentConversationSummary,
  AgentMessageView,
  AgentPendingActionPreview,
  AgentPendingActionStatus,
  AgentPendingActionView,
  AgentRunStats,
} from '@linggo/core/types';
import {
  LingGoHttpError,
  type AppendLingGoMessageInput,
  type BeginChatRunInput,
  type BeginChatRunResult,
  type ClaimPendingActionInput,
  type ClaimWriteToolExecutionInput,
  type CompleteToolExecutionInput,
  type FinishChatRunInput,
  type FinishChatRunResult,
  type LingGoConversationDetail,
  type LingGoConversationListResult,
  type LingGoProductionStore,
  type LingGoRequestContext,
  type LingGoStoreScope,
  type SaveTextChatTurnInput,
  type SaveTextChatTurnResult,
  type SelfUsageItem,
  type StoredKvSettingRecord,
  type StoredPendingActionRecord,
  type WorkspaceUsageSummaryRow,
} from '@linggo/server/index';
import { Prisma } from '@prisma/client';
import { getPrismaClient, isMySqlAvailable } from '../prisma';

function encodeCursor(updatedAt: Date, id: number): string {
  return Buffer.from(
    JSON.stringify({ u: updatedAt.toISOString(), id }),
    'utf8'
  ).toString('base64url');
}

function decodeCursor(cursor: string): { updatedAt: Date; id: number } | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8')
    ) as { u?: string; id?: number };
    if (!parsed.u || typeof parsed.id !== 'number') return null;
    const d = new Date(parsed.u);
    if (Number.isNaN(d.getTime())) return null;
    return { updatedAt: d, id: parsed.id };
  } catch {
    return null;
  }
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function safeParsePreview(
  raw: string | null | undefined
): AgentPendingActionPreview | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as AgentPendingActionPreview;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function safeParseAttachments(raw: string | null | undefined): AgentAttachment[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AgentAttachment[]) : [];
  } catch {
    return [];
  }
}

function safeParseUsage(raw: string | null | undefined): AgentRunStats | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as AgentRunStats) : null;
  } catch {
    return null;
  }
}

function toPendingActionView(row: {
  id: number;
  conversationId: number;
  messageId: number;
  callId: string;
  operationId: string;
  toolName: string;
  toolTitle: string;
  argsJson: string;
  previewJson: string | null;
  metaJson?: string | null;
  status: string;
  resultSummary: string | null;
  errorMessage: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}): AgentPendingActionView {
  const parsedMeta = row.metaJson ? safeParseJsonObject(row.metaJson) : undefined;
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    callId: row.callId,
    operationId: row.operationId,
    toolName: row.toolName,
    toolTitle: row.toolTitle,
    args: safeParseJsonObject(row.argsJson),
    preview: safeParsePreview(row.previewJson),
    ...(parsedMeta && Object.keys(parsedMeta).length > 0 ? { meta: parsedMeta } : {}),
    status: row.status as AgentPendingActionStatus,
    resultSummary: row.resultSummary ?? undefined,
    errorMessage: row.errorMessage ?? undefined,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toStoredPendingActionRecord(row: {
  id: number;
  conversationId: number;
  messageId: number;
  callId: string;
  ownerSub: string;
  scopeId: string;
  operationId: string;
  toolName: string;
  toolVersion: string;
  targetRef: string | null;
  targetVersion: string | null;
  toolTitle: string;
  argsJson: string;
  metaJson?: string | null;
  status: string;
  resultSummary: string | null;
  errorMessage: string | null;
  expiresAt: Date;
}): StoredPendingActionRecord {
  const parsedMeta = row.metaJson ? safeParseJsonObject(row.metaJson) : null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    callId: row.callId,
    ownerSub: row.ownerSub,
    scopeId: row.scopeId,
    operationId: row.operationId,
    toolName: row.toolName,
    toolVersion: row.toolVersion,
    targetRef: row.targetRef,
    targetVersion: row.targetVersion,
    toolTitle: row.toolTitle,
    args: safeParseJsonObject(row.argsJson),
    meta: parsedMeta,
    status: row.status as AgentPendingActionStatus,
    resultSummary: row.resultSummary,
    errorMessage: row.errorMessage,
    expiresAt: row.expiresAt,
  };
}

function isConcurrencyConflictError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: string; meta?: { code?: string; message?: string }; message?: string };
  if (rec.code === 'P2034' || rec.code === 'P2028') return true;
  if (rec.meta?.code === '1213' || rec.meta?.code === '1205') return true;
  const msg = `${rec.message ?? ''} ${rec.meta?.message ?? ''}`;
  return (
    msg.includes('Deadlock') ||
    msg.includes('1213') ||
    msg.includes('Lock wait timeout') ||
    msg.includes('write conflict')
  );
}

function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: string; meta?: { code?: string; message?: string }; message?: string };
  if (rec.code === 'P2002' || rec.code === 'ER_DUP_ENTRY') return true;
  if (rec.meta?.code === '1062') return true;
  const msg = `${rec.message ?? ''} ${rec.meta?.message ?? ''}`;
  return msg.includes('1062') || msg.includes('Duplicate entry');
}

export const mysqlLingGoStore: LingGoProductionStore = {
  isAvailable: isMySqlAvailable,

  async recoverInterruptedOnStartup() {
    const prisma = getPrismaClient();
    if (!prisma) {
      return { interruptedRuns: 0, interruptedExecutions: 0, interruptedActions: 0 };
    }
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      const runs = await tx.lingGoRun.updateMany({
        where: { status: 'running' },
        data: { status: 'interrupted', finishedAt: now },
      });
      await tx.lingGoConversation.updateMany({
        where: { activeRunId: { not: null } },
        data: { activeRunId: null },
      });
      const execs = await tx.lingGoToolExecution.updateMany({
        where: { status: 'running' },
        data: {
          status: 'interrupted',
          sanitizedError: '服务重启导致执行结果未知，请先人工核对外部状态后再决定是否重新发起',
        },
      });
      const actions = await tx.lingGoPendingAction.updateMany({
        where: { status: 'executing' },
        data: {
          status: 'interrupted',
          errorMessage: '服务重启导致确认动作执行状态未知，请先核对业务状态后再重新发起',
        },
      });
      return {
        interruptedRuns: runs.count,
        interruptedExecutions: execs.count,
        interruptedActions: actions.count,
      };
    });
  },

  forContext<TExtras = Record<string, unknown>>(
    ctx: LingGoRequestContext<TExtras>
  ): LingGoStoreScope {
    const prisma = getPrismaClient();
    if (!prisma) {
      throw new LingGoHttpError('SERVICE_UNAVAILABLE', 'MySQL 未配置', 503);
    }

    const { scopeId } = ctx;
    const ownerSub = ctx.actor.sub;

    return {
      async listConversations(params): Promise<LingGoConversationListResult> {
        const limit = Math.min(Math.max(params?.limit ?? 30, 1), 100);
        const decoded = params?.cursor ? decodeCursor(params.cursor) : null;

        const rows = await prisma.lingGoConversation.findMany({
          where: {
            scopeId,
            ownerSub,
            ...(decoded
              ? {
                  OR: [
                    { updatedAt: { lt: decoded.updatedAt } },
                    { updatedAt: decoded.updatedAt, id: { lt: decoded.id } },
                  ],
                }
              : {}),
          },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          include: {
            pendingActions: {
              where: { status: 'pending' },
              select: { id: true },
              take: 1,
            },
          },
        });

        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const items: AgentConversationSummary[] = page.map((c) => ({
          id: c.id,
          title: c.title,
          lastPath: c.lastPath,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
          isRunning: Boolean(c.activeRunId),
          hasPendingAction: c.pendingActions.length > 0,
        }));

        const last = page[page.length - 1];
        return {
          items,
          nextCursor: hasMore && last ? encodeCursor(last.updatedAt, last.id) : null,
        };
      },

      async createConversation(params): Promise<AgentConversationSummary> {
        const row = await prisma.lingGoConversation.create({
          data: {
            scopeId,
            ownerSub,
            title: params?.title?.trim() || '新对话',
            lastPath: params?.lastPath || '/',
          },
        });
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

      async getConversationDetail(
        conversationId: number
      ): Promise<LingGoConversationDetail | null> {
        const conv = await prisma.lingGoConversation.findFirst({
          where: { id: conversationId, scopeId, ownerSub },
          include: {
            messages: {
              orderBy: { id: 'asc' },
            },
            pendingActions: {
              orderBy: { id: 'asc' },
            },
          },
        });
        if (!conv) return null;

        const actionsByMsg = new Map<number, AgentPendingActionView[]>();
        let hasPending = false;
        for (const pa of conv.pendingActions) {
          if (pa.status === 'pending') hasPending = true;
          const list = actionsByMsg.get(pa.messageId) ?? [];
          list.push(toPendingActionView(pa));
          actionsByMsg.set(pa.messageId, list);
        }

        const messages: AgentMessageView[] = conv.messages.map((m) =>
          toAgentMessageView(
            {
              id: m.id,
              conversationId: m.conversationId,
              role: m.role as 'user' | 'assistant' | 'tool',
              content: m.content,
              callId: m.callId,
              functionCallsJson: m.functionCallsJson,
              toolEventsJson: m.toolEventsJson,
              attachmentsJson: m.attachmentsJson,
              thinking: m.thinking,
              runStatsJson: m.runStatsJson,
              metaJson: m.metaJson,
              createdAt: m.createdAt,
            },
            actionsByMsg
          )
        );

        return {
          conversation: {
            id: conv.id,
            title: conv.title,
            lastPath: conv.lastPath,
            createdAt: conv.createdAt.toISOString(),
            updatedAt: conv.updatedAt.toISOString(),
            isRunning: Boolean(conv.activeRunId),
            hasPendingAction: hasPending,
          },
          messages,
        };
      },

      async conversationExists(conversationId: number): Promise<boolean> {
        const count = await prisma.lingGoConversation.count({
          where: { id: conversationId, scopeId, ownerSub },
        });
        return count > 0;
      },

      async getRecentMessages(
        conversationId: number,
        maxTurns: number
      ): Promise<AgentMessageView[]> {
        const takeRows = Math.max(maxTurns * 4, 24);
        const rowsDesc = await prisma.lingGoMessage.findMany({
          where: { conversationId, conversation: { scopeId, ownerSub } },
          orderBy: { id: 'desc' },
          take: takeRows,
        });
        const rows = rowsDesc.reverse();
        const msgIds = rows.map((r) => r.id);
        const actions =
          msgIds.length > 0
            ? await prisma.lingGoPendingAction.findMany({
                where: { conversationId, messageId: { in: msgIds } },
                orderBy: { id: 'asc' },
              })
            : [];
        const actionsByMsg = new Map<number, AgentPendingActionView[]>();
        for (const pa of actions) {
          const list = actionsByMsg.get(pa.messageId) ?? [];
          list.push(toPendingActionView(pa));
          actionsByMsg.set(pa.messageId, list);
        }
        return rows.map((m) =>
          toAgentMessageView(
            {
              id: m.id,
              conversationId: m.conversationId,
              role: m.role as 'user' | 'assistant' | 'tool',
              content: m.content,
              callId: m.callId,
              functionCallsJson: m.functionCallsJson,
              toolEventsJson: m.toolEventsJson,
              attachmentsJson: m.attachmentsJson,
              thinking: m.thinking,
              runStatsJson: m.runStatsJson,
              metaJson: m.metaJson,
              createdAt: m.createdAt,
            },
            actionsByMsg
          )
        );
      },

      async appendMessage(input: AppendLingGoMessageInput): Promise<AgentMessageView> {
        return prisma.$transaction(async (tx) => {
          const conv = await tx.lingGoConversation.findFirst({
            where: { id: input.conversationId, scopeId, ownerSub },
            select: { id: true },
          });
          if (!conv) {
            throw new LingGoHttpError('NOT_FOUND', '会话不存在或无权写入', 404);
          }
          const created = await tx.lingGoMessage.create({
            data: {
              conversationId: input.conversationId,
              runId: input.runId ?? null,
              role: input.role,
              content: input.content,
              callId: input.callId ?? null,
              functionCallsJson:
                input.functionCalls && input.functionCalls.length > 0
                  ? JSON.stringify(input.functionCalls)
                  : null,
              toolEventsJson:
                input.toolEvents && input.toolEvents.length > 0
                  ? JSON.stringify(input.toolEvents)
                  : null,
              attachmentsJson:
                input.attachments && input.attachments.length > 0
                  ? JSON.stringify(input.attachments)
                  : null,
              thinking: input.thinking ?? null,
              runStatsJson: input.usage ? JSON.stringify(input.usage) : null,
              metaJson: input.meta ? JSON.stringify(input.meta) : null,
            },
          });
          await tx.lingGoConversation.update({
            where: { id: input.conversationId },
            data: { updatedAt: new Date() },
          });
          return toAgentMessageView(
            {
              id: created.id,
              conversationId: created.conversationId,
              role: created.role as 'user' | 'assistant' | 'tool',
              content: created.content,
              callId: created.callId,
              functionCallsJson: created.functionCallsJson,
              toolEventsJson: created.toolEventsJson,
              attachmentsJson: created.attachmentsJson,
              thinking: created.thinking,
              runStatsJson: created.runStatsJson,
              metaJson: created.metaJson,
              createdAt: created.createdAt,
            },
            new Map()
          );
        });
      },

      async deleteConversation(conversationId: number): Promise<boolean> {
        return prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<
            Array<{ id: number; activeRunId: string | null }>
          >(
            Prisma.sql`SELECT id, activeRunId FROM LingGoConversation WHERE id = ${conversationId} AND scopeId = ${scopeId} AND ownerSub = ${ownerSub} FOR UPDATE`
          );
          if (locked.length === 0) return false;
          if (locked[0].activeRunId) {
            throw new LingGoHttpError(
              'CONFLICT',
              '会话正在运行中，请先停止后再删除',
              409
            );
          }

          const executing = await tx.lingGoPendingAction.findFirst({
            where: { conversationId, status: 'executing' },
            select: { id: true },
          });
          if (executing) {
            throw new LingGoHttpError(
              'CONFLICT',
              '当前会话有确认动作正在执行，无法删除',
              409
            );
          }

          // 兼容 relationMode="prisma"（无物理 ON DELETE CASCADE）：先显式删子表再删会话，避免孤儿记录
          await tx.lingGoPendingAction.deleteMany({
            where: { conversationId },
          });
          await tx.lingGoMessage.deleteMany({
            where: { conversationId },
          });
          await tx.lingGoConversation.delete({
            where: { id: conversationId },
          });
          return true;
        });
      },

      async rewindConversation(
        conversationId: number,
        messageId: number
      ): Promise<{
        restoredContent: string;
        restoredAttachments: AgentAttachment[];
      } | null> {
        return prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<
            Array<{ id: number; activeRunId: string | null }>
          >(
            Prisma.sql`SELECT id, activeRunId FROM LingGoConversation WHERE id = ${conversationId} AND scopeId = ${scopeId} AND ownerSub = ${ownerSub} FOR UPDATE`
          );
          if (locked.length === 0) return null;
          if (locked[0].activeRunId) {
            throw new LingGoHttpError(
              'CONFLICT',
              '会话正在运行中，请先停止后再撤回',
              409
            );
          }

          const executing = await tx.lingGoPendingAction.findFirst({
            where: { conversationId, status: 'executing' },
            select: { id: true },
          });
          if (executing) {
            throw new LingGoHttpError(
              'CONFLICT',
              '当前会话有确认动作正在执行，无法撤回',
              409
            );
          }

          const targetMsg = await tx.lingGoMessage.findFirst({
            where: { id: messageId, conversationId },
          });
          if (!targetMsg) return null;
          if (targetMsg.role !== 'user') {
            throw new LingGoHttpError('BAD_REQUEST', '只能撤回到用户消息', 400);
          }

          // 兼容 relationMode="prisma"：先显式清理关联到待撤回消息的 PendingAction，再删消息
          const doomedMsgs = await tx.lingGoMessage.findMany({
            where: { conversationId, id: { gte: messageId } },
            select: { id: true },
          });
          const doomedIds = doomedMsgs.map((m) => m.id);
          if (doomedIds.length > 0) {
            await tx.lingGoPendingAction.deleteMany({
              where: {
                conversationId,
                messageId: { in: doomedIds },
              },
            });
            await tx.lingGoMessage.deleteMany({
              where: {
                conversationId,
                id: { in: doomedIds },
              },
            });
          }

          await tx.lingGoConversation.update({
            where: { id: conversationId },
            data: { updatedAt: new Date() },
          });

          return {
            restoredContent: targetMsg.content,
            restoredAttachments: safeParseAttachments(targetMsg.attachmentsJson),
          };
        });
      },

      async beginChatRun(input: BeginChatRunInput): Promise<BeginChatRunResult> {
        try {
          return await prisma.$transaction(async (tx) => {
          // 1. 先检查 clientRequestId 是否已存在（幂等去重）
          const existingRun = await tx.lingGoRun.findUnique({
            where: {
              ownerSub_scopeId_clientRequestId: {
                ownerSub,
                scopeId,
                clientRequestId: input.clientRequestId,
              },
            },
          });

          if (existingRun) {
            if (existingRun.requestFingerprint !== input.requestFingerprint) {
              throw new LingGoHttpError(
                'CONFLICT',
                '同一个 clientRequestId 不允许用于不同的请求内容',
                409
              );
            }
            const conv = await tx.lingGoConversation.findFirst({
              where: { id: existingRun.conversationId, scopeId, ownerSub },
              select: { id: true, title: true },
            });
            const firstUserMsg = await tx.lingGoMessage.findFirst({
              where: {
                conversationId: existingRun.conversationId,
                runId: existingRun.runId,
                role: 'user',
              },
              orderBy: { id: 'asc' },
              select: { id: true },
            });
            return {
              deduped: true,
              conversationId: existingRun.conversationId,
              title: conv?.title ?? input.title ?? '新对话',
              runId: existingRun.runId,
              runStatus: existingRun.status,
              userMessageId: firstUserMsg?.id ?? 0,
              cancelledPendingActionIds: [],
            };
          }

          // 2. 加锁或创建会话
          let convId = input.conversationId;
          let title = input.title?.trim() || '新对话';

          if (convId !== undefined) {
            const locked = await tx.$queryRaw<
              Array<{ id: number; title: string; lastPath: string; activeRunId: string | null }>
            >(
              Prisma.sql`SELECT id, title, lastPath, activeRunId FROM LingGoConversation WHERE id = ${convId} AND scopeId = ${scopeId} AND ownerSub = ${ownerSub} FOR UPDATE`
            );
            if (locked.length === 0) {
              throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
            }
            if (locked[0].activeRunId) {
              throw new LingGoHttpError(
                'CONFLICT',
                '当前会话已有正在执行的任务，请等待完成或先停止',
                409
              );
            }
            const executingPa = await tx.lingGoPendingAction.findFirst({
              where: { conversationId: convId, status: 'executing' },
              select: { id: true },
            });
            if (executingPa) {
              throw new LingGoHttpError(
                'CONFLICT',
                '当前会话有确认动作正在执行，请等待执行完成',
                409
              );
            }
            title = locked[0].title;
            await tx.lingGoConversation.update({
              where: { id: convId },
              data: {
                activeRunId: input.runId,
                lastPath: input.lastPath || locked[0].lastPath,
                updatedAt: new Date(),
              },
            });
          } else {
            const created = await tx.lingGoConversation.create({
              data: {
                scopeId,
                ownerSub,
                title,
                lastPath: input.lastPath || '/',
                activeRunId: input.runId,
              },
            });
            convId = created.id;
            title = created.title;
          }

          // 3. 新发消息时自动取消该会话下仍处于 pending 的旧确认卡
          const pendingToCancel = await tx.lingGoPendingAction.findMany({
            where: { conversationId: convId, status: 'pending' },
            select: { id: true },
          });
          const cancelledIds = pendingToCancel.map((p) => p.id);
          if (cancelledIds.length > 0) {
            await tx.lingGoPendingAction.updateMany({
              where: { id: { in: cancelledIds }, status: 'pending' },
              data: {
                status: 'cancelled',
                errorMessage: '用户发送了新消息，原待确认操作已自动取消',
              },
            });
          }

          // 4. 插入 running 状态的 LingGoRun（并发相同 clientRequestId 由唯一索引兜底）
          try {
            await tx.lingGoRun.create({
              data: {
                runId: input.runId,
                clientRequestId: input.clientRequestId,
                ownerSub,
                scopeId,
                conversationId: convId,
                requestFingerprint: input.requestFingerprint,
                status: 'running',
                model: input.model ?? null,
                startedAt: new Date(),
              },
            });
          } catch (err) {
            if (isDuplicateKeyError(err)) {
              throw new LingGoHttpError(
                'CONFLICT',
                '检测到重复并发请求，请稍后重试或查询原会话',
                409
              );
            }
            throw err;
          }

          // 5. 写入用户消息
          const userMsg = await tx.lingGoMessage.create({
            data: {
              conversationId: convId,
              runId: input.runId,
              role: 'user',
              content: input.userContent,
              attachmentsJson:
                input.attachments && input.attachments.length > 0
                  ? JSON.stringify(input.attachments)
                  : null,
              metaJson:
                input.meta || input.pageContext
                  ? JSON.stringify({
                      ...(input.meta ?? {}),
                      ...(input.pageContext ? { pageContext: input.pageContext } : {}),
                    })
                  : null,
            },
          });

          return {
            deduped: false,
            conversationId: convId,
            title,
            runId: input.runId,
            runStatus: 'running',
            userMessageId: userMsg.id,
            cancelledPendingActionIds: cancelledIds,
          };
          });
        } catch (err) {
          if (err instanceof LingGoHttpError) throw err;
          if (isDuplicateKeyError(err) || isConcurrencyConflictError(err)) {
            throw new LingGoHttpError(
              'CONFLICT',
              '当前会话存在并发请求冲突，请稍后重试',
              409
            );
          }
          throw err;
        }
      },

      async finishChatRun(input: FinishChatRunInput): Promise<FinishChatRunResult> {
        return prisma.$transaction(async (tx) => {
          const now = new Date();
          const usageRecord = input.usage as (AgentRunStats & { estimatedCostUsd?: number }) | null | undefined;
          const scalarCost =
            usageRecord && typeof usageRecord.estimatedCostUsd === 'number'
              ? new Prisma.Decimal(usageRecord.estimatedCostUsd)
              : undefined;

          await tx.lingGoRun.updateMany({
            where: { runId: input.runId, ownerSub, scopeId },
            data: {
              status: input.status,
              model: input.model ?? undefined,
              ...(input.usage
                ? {
                    inputTokens: input.usage.inputTokens ?? 0,
                    outputTokens: input.usage.outputTokens ?? 0,
                    totalTokens:
                      input.usage.totalTokens ??
                      (input.usage.inputTokens ?? 0) + (input.usage.outputTokens ?? 0),
                    durationMs: input.usage.durationMs ?? 0,
                    steps: input.usage.steps ?? 0,
                    ...(scalarCost !== undefined ? { estimatedCostUsd: scalarCost } : {}),
                    usageJson: JSON.stringify(input.usage),
                  }
                : {}),
              pricingSnapshotJson: input.pricingSnapshot
                ? JSON.stringify(input.pricingSnapshot)
                : undefined,
              finishedAt: now,
            },
          });

          // 仅当 activeRunId 仍为当前 runId 时释放锁
          await tx.lingGoConversation.updateMany({
            where: {
              id: input.conversationId,
              scopeId,
              ownerSub,
              activeRunId: input.runId,
            },
            data: {
              activeRunId: null,
              updatedAt: now,
            },
          });

          const hasAssistantContent =
            typeof input.assistantContent === 'string' &&
            input.assistantContent.length > 0;
          const hasPendingActions =
            Array.isArray(input.pendingActions) && input.pendingActions.length > 0;
          const hasToolData =
            (input.functionCalls && input.functionCalls.length > 0) ||
            (input.toolEvents && input.toolEvents.length > 0) ||
            Boolean(input.thinking);

          if (!hasAssistantContent && !hasPendingActions && !hasToolData) {
            return { assistantMessage: null, pendingActions: [] };
          }

          const assistantMsg = await tx.lingGoMessage.create({
            data: {
              conversationId: input.conversationId,
              runId: input.runId,
              role: 'assistant',
              content: input.assistantContent ?? '',
              thinking: input.thinking ?? null,
              functionCallsJson:
                input.functionCalls && input.functionCalls.length > 0
                  ? JSON.stringify(input.functionCalls)
                  : null,
              toolEventsJson:
                input.toolEvents && input.toolEvents.length > 0
                  ? JSON.stringify(input.toolEvents)
                  : null,
              runStatsJson: input.usage ? JSON.stringify(input.usage) : null,
              metaJson: input.meta ? JSON.stringify(input.meta) : null,
            },
          });

          let createdActions: AgentPendingActionView[] = [];
          if (hasPendingActions && input.pendingActions) {
            await tx.lingGoPendingAction.createMany({
              data: input.pendingActions.map((draft) => ({
                conversationId: input.conversationId,
                messageId: assistantMsg.id,
                callId: draft.callId,
                ownerSub,
                scopeId,
                operationId: draft.operationId,
                toolName: draft.toolName,
                toolVersion: draft.toolVersion ?? '1',
                targetRef: draft.targetRef ?? null,
                targetVersion: draft.targetVersion ?? null,
                toolTitle: draft.toolTitle,
                argsJson: JSON.stringify(draft.args ?? {}),
                previewJson: draft.preview ? JSON.stringify(draft.preview) : null,
                metaJson: draft.meta ? JSON.stringify(draft.meta) : null,
                status: 'pending',
                expiresAt: draft.expiresAt,
              })),
            });
            const inserted = await tx.lingGoPendingAction.findMany({
              where: { messageId: assistantMsg.id },
              orderBy: { id: 'asc' },
            });
            createdActions = inserted.map(toPendingActionView);
          }

          const actionMap = new Map<number, AgentPendingActionView[]>();
          if (createdActions.length > 0) {
            actionMap.set(assistantMsg.id, createdActions);
          }

          return {
            assistantMessage: toAgentMessageView(
              {
                id: assistantMsg.id,
                conversationId: assistantMsg.conversationId,
                role: 'assistant',
                content: assistantMsg.content,
                callId: null,
                functionCallsJson: assistantMsg.functionCallsJson,
                toolEventsJson: assistantMsg.toolEventsJson,
                attachmentsJson: assistantMsg.attachmentsJson,
                thinking: assistantMsg.thinking,
                runStatsJson: assistantMsg.runStatsJson,
                metaJson: assistantMsg.metaJson,
                createdAt: assistantMsg.createdAt,
              },
              actionMap
            ),
            pendingActions: createdActions,
          };
        });
      },

      async saveTextChatTurn(
        input: SaveTextChatTurnInput
      ): Promise<SaveTextChatTurnResult> {
        const begun = await this.beginChatRun!({
          conversationId: input.conversationId,
          title: input.title,
          lastPath: input.lastPath,
          runId: input.runId,
          clientRequestId: input.clientRequestId,
          requestFingerprint: input.requestFingerprint,
          userContent: input.userContent,
          attachments: input.attachments,
          model: input.model,
        });
        const finished = await this.finishChatRun!({
          conversationId: begun.conversationId,
          runId: begun.runId,
          status: 'completed',
          assistantContent: input.assistantContent,
          thinking: input.thinking,
          functionCalls: input.functionCalls,
          toolEvents: input.toolEvents,
          meta: input.meta,
          model: input.model,
          usage: input.usage,
        });
        if (!finished.assistantMessage) {
          throw new LingGoHttpError('INTERNAL_ERROR', '助手消息落库失败', 500);
        }
        return {
          conversationId: begun.conversationId,
          title: begun.title,
          userMessageId: begun.userMessageId,
          assistantMessage: finished.assistantMessage,
        };
      },

      async claimWriteToolExecution(
        input: ClaimWriteToolExecutionInput
      ): Promise<{ operationId: string }> {
        try {
          await prisma.lingGoToolExecution.create({
            data: {
              operationId: input.operationId,
              runId: input.runId,
              toolCallId: input.toolCallId ?? null,
              ownerSub,
              scopeId,
              conversationId: input.conversationId,
              toolName: input.toolName,
              targetRef: input.targetRef ?? null,
              bizOpKey: input.bizOpKey,
              status: 'running',
              requestId: input.requestId,
            },
          });
          return { operationId: input.operationId };
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new LingGoHttpError(
              'CONFLICT',
              '相同业务操作正在执行或已处理，请勿重复提交（如之前因中断未确认，请先核对业务状态）',
              409
            );
          }
          throw err;
        }
      },

      async getPendingAction(
        actionId: number
      ): Promise<StoredPendingActionRecord | null> {
        const row = await prisma.lingGoPendingAction.findFirst({
          where: { id: actionId, scopeId, ownerSub },
        });
        return row ? toStoredPendingActionRecord(row) : null;
      },

      async cancelPendingAction(
        actionId: number
      ): Promise<AgentPendingActionView | null> {
        return prisma.$transaction(async (tx) => {
          const row = await tx.lingGoPendingAction.findFirst({
            where: { id: actionId, scopeId, ownerSub },
          });
          if (!row) return null;

          if (row.status !== 'pending') {
            throw new LingGoHttpError(
              'CONFLICT',
              `该操作当前状态为 ${row.status}，无法取消`,
              409
            );
          }

          const updated = await tx.lingGoPendingAction.updateMany({
            where: { id: actionId, scopeId, ownerSub, status: 'pending' },
            data: {
              status: 'cancelled',
              resultSummary: '用户已取消',
            },
          });
          if (updated.count === 0) {
            throw new LingGoHttpError('CONFLICT', '该操作状态已变更，无法取消', 409);
          }

          const after = await tx.lingGoPendingAction.findUnique({
            where: { id: actionId },
          });
          return after ? toPendingActionView(after) : null;
        });
      },

      async claimPendingAction(
        input: ClaimPendingActionInput
      ): Promise<StoredPendingActionRecord> {
        try {
          return await prisma.$transaction(async (tx) => {
          const row = await tx.lingGoPendingAction.findFirst({
            where: { id: input.actionId, scopeId, ownerSub },
          });
          if (!row) {
            throw new LingGoHttpError('NOT_FOUND', '待确认操作不存在或无权访问', 404);
          }

          // 先锁所属会话，确保不与同一会话的活跃对话并发冲突
          const lockedConv = await tx.$queryRaw<
            Array<{ id: number; activeRunId: string | null }>
          >(
            Prisma.sql`SELECT id, activeRunId FROM LingGoConversation WHERE id = ${row.conversationId} AND scopeId = ${scopeId} AND ownerSub = ${ownerSub} FOR UPDATE`
          );
          if (lockedConv.length === 0) {
            throw new LingGoHttpError('NOT_FOUND', '所属会话不存在或无权访问', 404);
          }
          if (lockedConv[0].activeRunId) {
            throw new LingGoHttpError(
              'CONFLICT',
              '所属会话正在运行中，请先停止对话后再确认执行',
              409
            );
          }

          const now = new Date();
          if (row.status === 'pending' && row.expiresAt.getTime() <= now.getTime()) {
            await tx.lingGoPendingAction.updateMany({
              where: { id: row.id, status: 'pending' },
              data: {
                status: 'expired',
                errorMessage: '确认卡已过期，请重新发起操作',
              },
            });
            throw new LingGoHttpError('CONFLICT', '确认卡已过期，请重新发起', 409);
          }

          if (row.status !== 'pending') {
            throw new LingGoHttpError(
              'CONFLICT',
              `该操作当前状态为 ${row.status}，不可重复执行`,
              409
            );
          }

          // 条件抢占 pending -> executing
          const claimed = await tx.lingGoPendingAction.updateMany({
            where: {
              id: row.id,
              scopeId,
              ownerSub,
              status: 'pending',
              expiresAt: { gt: now },
            },
            data: { status: 'executing' },
          });
          if (claimed.count === 0) {
            throw new LingGoHttpError('CONFLICT', '该操作已被其他请求处理', 409);
          }

          // 写入 LingGoToolExecution（依靠 activeBizOpKey 生成列唯一索引防跨会话并发重复）
          try {
            await tx.lingGoToolExecution.create({
              data: {
                operationId: input.operationId,
                runId: null,
                toolCallId: row.callId,
                ownerSub,
                scopeId,
                conversationId: row.conversationId,
                toolName: input.toolName,
                targetRef: input.targetRef ?? row.targetRef,
                bizOpKey: input.bizOpKey,
                status: 'running',
                requestId: input.requestId,
              },
            });
          } catch (err) {
            if (isDuplicateKeyError(err)) {
              throw new LingGoHttpError(
                'CONFLICT',
                '相同业务操作正在执行、已成功或上次因中断状态未明，已阻止重复执行',
                409
              );
            }
            throw err;
          }

          return toStoredPendingActionRecord({ ...row, status: 'executing' });
          });
        } catch (err) {
          if (err instanceof LingGoHttpError) throw err;
          if (isDuplicateKeyError(err) || isConcurrencyConflictError(err)) {
            throw new LingGoHttpError(
              'CONFLICT',
              '该操作存在并发竞争，已被其他请求处理',
              409
            );
          }
          throw err;
        }
      },

      async completeToolExecution(
        input: CompleteToolExecutionInput
      ): Promise<AgentPendingActionView | null> {
        return prisma.$transaction(async (tx) => {
          await tx.lingGoToolExecution.updateMany({
            where: { operationId: input.operationId, scopeId, ownerSub },
            data: {
              status: input.status,
              receiptId: input.receiptId ?? null,
              sanitizedError: input.sanitizedError ?? null,
            },
          });

          if (!input.pendingActionId) return null;

          const paStatus =
            input.pendingActionStatus ??
            (input.status === 'succeeded'
              ? 'confirmed'
              : input.status === 'interrupted'
                ? 'interrupted'
                : 'failed');

          await tx.lingGoPendingAction.updateMany({
            where: { id: input.pendingActionId, scopeId, ownerSub },
            data: {
              status: paStatus,
              resultSummary: input.resultSummary ?? null,
              errorMessage: input.errorMessage ?? null,
            },
          });

          const updated = await tx.lingGoPendingAction.findUnique({
            where: { id: input.pendingActionId },
          });
          return updated ? toPendingActionView(updated) : null;
        });
      },

      async getKvSetting(settingKey: string): Promise<StoredKvSettingRecord | null> {
        const row = await prisma.lingGoKvSetting.findUnique({
          where: { scopeId_settingKey: { scopeId, settingKey } },
        });
        if (!row) return null;
        return {
          scopeId: row.scopeId,
          settingKey: row.settingKey,
          value: row.value,
          version: row.version,
          updatedAt: row.updatedAt.toISOString(),
        };
      },

      async putKvSetting(
        settingKey: string,
        value: string,
        expectedVersion?: number
      ): Promise<StoredKvSettingRecord> {
        return prisma.$transaction(async (tx) => {
          const existing = await tx.lingGoKvSetting.findUnique({
            where: { scopeId_settingKey: { scopeId, settingKey } },
          });

          if (!existing) {
            if (expectedVersion !== undefined && expectedVersion !== 0) {
              throw new LingGoHttpError(
                'CONFLICT',
                '配置版本不匹配（记录尚未创建），请刷新后重试',
                409
              );
            }
            const created = await tx.lingGoKvSetting.create({
              data: {
                scopeId,
                settingKey,
                value,
                version: 1,
              },
            });
            return {
              scopeId: created.scopeId,
              settingKey: created.settingKey,
              value: created.value,
              version: created.version,
              updatedAt: created.updatedAt.toISOString(),
            };
          }

          if (expectedVersion !== undefined && existing.version !== expectedVersion) {
            throw new LingGoHttpError(
              'CONFLICT',
              `配置已被他人更新（当前版本 ${existing.version}，提交版本 ${expectedVersion}），请刷新后重试`,
              409
            );
          }

          const updated = await tx.lingGoKvSetting.updateMany({
            where: {
              scopeId,
              settingKey,
              version: existing.version,
            },
            data: {
              value,
              version: existing.version + 1,
            },
          });
          if (updated.count === 0) {
            throw new LingGoHttpError(
              'CONFLICT',
              '配置存在并发修改冲突，请刷新后重试',
              409
            );
          }

          const fresh = await tx.lingGoKvSetting.findUniqueOrThrow({
            where: { scopeId_settingKey: { scopeId, settingKey } },
          });
          return {
            scopeId: fresh.scopeId,
            settingKey: fresh.settingKey,
            value: fresh.value,
            version: fresh.version,
            updatedAt: fresh.updatedAt.toISOString(),
          };
        });
      },

      async getSelfUsage(params): Promise<SelfUsageItem[]> {
        const limit = Math.min(Math.max(params?.limit ?? 50, 1), 200);
        const startedAtFilter: { gte?: Date; lte?: Date } = {};
        if (params?.fromDateUtc) {
          startedAtFilter.gte = new Date(`${params.fromDateUtc}T00:00:00.000Z`);
        }
        if (params?.toDateUtc) {
          startedAtFilter.lte = new Date(`${params.toDateUtc}T23:59:59.999Z`);
        }

        const rows = await prisma.lingGoRun.findMany({
          where: {
            scopeId,
            ownerSub,
            ...(Object.keys(startedAtFilter).length > 0
              ? { startedAt: startedAtFilter }
              : {}),
          },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          take: limit,
        });

        return rows.map((r) => {
          const usage = safeParseUsage(r.usageJson);
          const rawUsage = safeParseJsonObject(r.usageJson);
          const inputTokens = r.inputTokens || usage?.inputTokens || 0;
          const outputTokens = r.outputTokens || usage?.outputTokens || 0;
          const totalTokens = r.totalTokens || usage?.totalTokens || inputTokens + outputTokens;
          const durationMs = r.durationMs || usage?.durationMs || 0;
          const steps = r.steps || usage?.steps || 1;
          const partial = r.status !== 'completed' || Boolean(usage?.partial);
          const rawCost = rawUsage.estimatedCostUsd;
          const estimatedCostUsd =
            r.estimatedCostUsd !== null && r.estimatedCostUsd !== undefined
              ? Number(r.estimatedCostUsd)
              : typeof rawCost === 'number'
                ? rawCost
                : null;
          return {
            runId: r.runId,
            conversationId: r.conversationId,
            status: r.status,
            model: r.model,
            inputTokens,
            outputTokens,
            totalTokens,
            durationMs,
            steps,
            toolCount: typeof rawUsage.toolCount === 'number' ? rawUsage.toolCount : 0,
            estimatedCostUsd,
            partial,
            startedAt: r.startedAt.toISOString(),
            finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
          };
        });
      },

      async getWorkspaceUsageSummary(params): Promise<WorkspaceUsageSummaryRow[]> {
        // 数据库端使用索引标量列按 UTC 日期与模型聚合，不返回任何 ownerSub / conversationId / 文本
        const fromDate = params?.fromDateUtc
          ? new Date(`${params.fromDateUtc}T00:00:00.000Z`)
          : new Date(Date.now() - 30 * 86_400_000);
        const toDate = params?.toDateUtc
          ? new Date(`${params.toDateUtc}T23:59:59.999Z`)
          : new Date(Date.now() + 86_400_000);

        const rows = await prisma.$queryRaw<
          Array<{
            dateUtc: string;
            model: string;
            runCount: bigint | number;
            partialCount: bigint | number;
            inputTokens: bigint | number | string | null;
            outputTokens: bigint | number | string | null;
            totalTokens: bigint | number | string | null;
            durationMs: bigint | number | string | null;
            estimatedCostUsd: number | string | null;
          }>
        >(Prisma.sql`
          SELECT
            DATE_FORMAT(startedAt, '%Y-%m-%d') AS dateUtc,
            COALESCE(model, 'unknown') AS model,
            COUNT(*) AS runCount,
            SUM(CASE WHEN status IN ('aborted', 'interrupted', 'failed') THEN 1 ELSE 0 END) AS partialCount,
            COALESCE(SUM(inputTokens), 0) AS inputTokens,
            COALESCE(SUM(outputTokens), 0) AS outputTokens,
            COALESCE(SUM(totalTokens), 0) AS totalTokens,
            COALESCE(SUM(durationMs), 0) AS durationMs,
            SUM(estimatedCostUsd) AS estimatedCostUsd
          FROM LingGoRun
          WHERE scopeId = ${scopeId}
            AND startedAt >= ${fromDate}
            AND startedAt <= ${toDate}
          GROUP BY DATE_FORMAT(startedAt, '%Y-%m-%d'), COALESCE(model, 'unknown')
          ORDER BY dateUtc DESC, model ASC
        `);

        return rows.map((r) => ({
          dateUtc: String(r.dateUtc),
          model: String(r.model),
          runCount: Number(r.runCount),
          partialCount: Number(r.partialCount),
          inputTokens: Number(r.inputTokens ?? 0),
          outputTokens: Number(r.outputTokens ?? 0),
          totalTokens: Number(r.totalTokens ?? 0),
          durationMs: Number(r.durationMs ?? 0),
          estimatedCostUsd:
            r.estimatedCostUsd === null || r.estimatedCostUsd === undefined
              ? null
              : Number(r.estimatedCostUsd),
        }));
      },
    };
  },
};
