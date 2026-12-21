import { toAgentMessageView } from '@linggo/core/history';
import type {
  AgentConversationSummary,
  AgentMessageView,
} from '@linggo/core/types';
import {
  LingGoHttpError,
  type LingGoConversationDetail,
  type LingGoConversationListResult,
  type LingGoProductionStore,
  type LingGoRequestContext,
  type LingGoStoreScope,
  type SaveTextChatTurnInput,
  type SaveTextChatTurnResult,
} from '@linggo/server/index';
import { getPrismaClient, isMySqlAvailable } from '../prisma';

function encodeCursor(updatedAt: Date, id: number): string {
  return Buffer.from(JSON.stringify({ u: updatedAt.toISOString(), id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { updatedAt: Date; id: number } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      u?: string;
      id?: number;
    };
    if (!parsed.u || typeof parsed.id !== 'number') return null;
    const d = new Date(parsed.u);
    if (Number.isNaN(d.getTime())) return null;
    return { updatedAt: d, id: parsed.id };
  } catch {
    return null;
  }
}

export const mysqlLingGoStore: LingGoProductionStore = {
  isAvailable: isMySqlAvailable,

  forContext(ctx: LingGoRequestContext): LingGoStoreScope {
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
              where: { status: 'pending' },
              select: { id: true },
              take: 1,
            },
          },
        });
        if (!conv) return null;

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
              createdAt: m.createdAt,
            },
            new Map()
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
            hasPendingAction: conv.pendingActions.length > 0,
          },
          messages,
        };
      },

      async saveTextChatTurn(
        input: SaveTextChatTurnInput
      ): Promise<SaveTextChatTurnResult> {
        return prisma.$transaction(async (tx) => {
          let convId = input.conversationId;
          let title = input.title?.trim() || '新对话';

          if (convId !== undefined) {
            const existing = await tx.lingGoConversation.findFirst({
              where: { id: convId, scopeId, ownerSub },
            });
            if (!existing) {
              throw new LingGoHttpError('NOT_FOUND', '目标会话不存在或无权访问', 404);
            }
            title = existing.title;
            await tx.lingGoConversation.update({
              where: { id: existing.id },
              data: {
                lastPath: input.lastPath || existing.lastPath,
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
              },
            });
            convId = created.id;
            title = created.title;
          }

          const now = new Date();
          await tx.lingGoRun.create({
            data: {
              runId: input.runId,
              clientRequestId: input.clientRequestId,
              ownerSub,
              scopeId,
              conversationId: convId,
              requestFingerprint: input.requestFingerprint,
              status: 'completed',
              model: input.model ?? 'mock-v17',
              usageJson: input.usage ? JSON.stringify(input.usage) : null,
              startedAt: now,
              finishedAt: now,
            },
          });

          const userMsg = await tx.lingGoMessage.create({
            data: {
              conversationId: convId,
              runId: input.runId,
              role: 'user',
              content: input.userContent,
            },
          });

          const assistantMsg = await tx.lingGoMessage.create({
            data: {
              conversationId: convId,
              runId: input.runId,
              role: 'assistant',
              content: input.assistantContent,
              runStatsJson: input.usage ? JSON.stringify(input.usage) : null,
            },
          });

          return {
            conversationId: convId,
            title,
            userMessageId: userMsg.id,
            assistantMessage: toAgentMessageView(
              {
                id: assistantMsg.id,
                conversationId: assistantMsg.conversationId,
                role: 'assistant',
                content: assistantMsg.content,
                callId: null,
                functionCallsJson: null,
                toolEventsJson: null,
                attachmentsJson: null,
                createdAt: assistantMsg.createdAt,
              },
              new Map()
            ),
          };
        });
      },
    };
  },
};
