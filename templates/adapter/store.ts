import {
  type AgentAttachment,
  type AgentConversationSummary,
  type AgentMessageView,
  type AgentPendingActionView,
  type AgentRunStats,
  type AgentToolEvent,
  type StoredFunctionCall,
  getActiveRun,
  serializeToolEventsAndRunStats,
  toAgentMessageView,
} from '@/lib/linggo-core';

export interface StoredConversation {
  id: number;
  scopeId: number;
  title: string;
  lastPath: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  thinking: string | null;
  callId: string | null;
  functionCallsJson: string | null;
  toolEventsJson: string | null;
  attachmentsJson: string | null;
  runStatsJson: string | null;
  createdAt: Date;
  pendingActions: StoredPendingAction[];
}

export interface StoredPendingAction {
  id: number;
  conversationId: number;
  messageId: number;
  callId: string;
  toolName: string;
  toolTitle: string;
  argsJson: string;
  previewJson: string | null;
  status: AgentPendingActionView['status'];
  resultSummary: string | null;
  errorMessage: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// 单人示例的身份只用于内存会话，接入时改为服务端鉴权得到的用户标识。
export const demoOwner = 'linggo-demo';

export function toPendingView(row: StoredPendingAction): AgentPendingActionView {
  const args: unknown = JSON.parse(row.argsJson);
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('待确认参数格式错误');
  }
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    callId: row.callId,
    toolName: row.toolName,
    toolTitle: row.toolTitle,
    args: args as Record<string, unknown>,
    status: row.status,
    resultSummary: row.resultSummary,
    errorMessage: row.errorMessage,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface MemoryStoreState {
  nextConvId: number;
  nextMsgId: number;
  nextActionId: number;
  conversations: Map<number, StoredConversation>;
  messages: StoredMessage[];
  pendingActions: Map<number, StoredPendingAction>;
  kv: Map<string, string>;
}

const g = globalThis as unknown as { __linggoKitStore?: MemoryStoreState };
const state: MemoryStoreState =
  g.__linggoKitStore ??
  (g.__linggoKitStore = {
    nextConvId: 1,
    nextMsgId: 1,
    nextActionId: 1,
    conversations: new Map(),
    messages: [],
    pendingActions: new Map(),
    kv: new Map(),
  });

/**
 * 极简内存存储适配器（零数据库依赖，新项目 1 分钟即可跑通对话）。
 * 生产环境只需将本文件的方法替换为 Prisma（参考 templates/prisma/linggo.prisma）即可持久化。
 */
export const linggoStore = {
  isAvailable: () => true,

  readKv(key: string): string | null {
    return state.kv.get(key) ?? null;
  },

  writeKv(key: string, value: string): void {
    state.kv.set(key, value);
  },

  listConversations(scopeId = 1): AgentConversationSummary[] {
    const list = Array.from(state.conversations.values())
      .filter((c) => c.scopeId === scopeId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return list.map((c) => {
      const hasPendingAction = Array.from(state.pendingActions.values()).some(
        (pa) => pa.conversationId === c.id && pa.status === 'pending'
      );
      return {
        id: c.id,
        title: c.title,
        lastPath: c.lastPath,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        isRunning: Boolean(getActiveRun(c.id, demoOwner, c.scopeId)),
        hasPendingAction,
      };
    });
  },

  createConversation(params: { scopeId?: number; title?: string; lastPath?: string }): AgentConversationSummary {
    const now = new Date();
    const conv: StoredConversation = {
      id: state.nextConvId++,
      scopeId: params.scopeId ?? 1,
      title: params.title?.trim() || '新对话',
      lastPath: params.lastPath || '/',
      createdAt: now,
      updatedAt: now,
    };
    state.conversations.set(conv.id, conv);
    return {
      id: conv.id,
      title: conv.title,
      lastPath: conv.lastPath,
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
      isRunning: false,
      hasPendingAction: false,
    };
  },

  getConversation(id: number): StoredConversation | null {
    return state.conversations.get(id) ?? null;
  },

  updateConversation(id: number, patch: Partial<Pick<StoredConversation, 'title' | 'lastPath'>>): void {
    const conv = state.conversations.get(id);
    if (!conv) return;
    if (patch.title !== undefined) conv.title = patch.title;
    if (patch.lastPath !== undefined) conv.lastPath = patch.lastPath;
    conv.updatedAt = new Date();
  },

  deleteConversation(id: number): boolean {
    if (!state.conversations.has(id)) return false;
    state.conversations.delete(id);
    state.messages = state.messages.filter((m) => m.conversationId !== id);
    for (const [aid, pa] of state.pendingActions.entries()) {
      if (pa.conversationId === id) state.pendingActions.delete(aid);
    }
    return true;
  },

  getRawMessages(conversationId: number): StoredMessage[] {
    return state.messages
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.id - b.id);
  },

  getSerializedMessages(conversationId: number): AgentMessageView[] {
    const rows = this.getRawMessages(conversationId);
    const pending = new Map<number, AgentPendingActionView[]>();
    for (const row of rows) {
      if (row.pendingActions.length) pending.set(row.id, row.pendingActions.map(toPendingView));
    }
    return rows.map(row => toAgentMessageView(row, pending));
  },

  appendMessage(params: {
    conversationId: number;
    role: 'user' | 'assistant' | 'tool';
    content: string;
    thinking?: string | null;
    callId?: string | null;
    functionCalls?: StoredFunctionCall[];
    toolEvents?: AgentToolEvent[];
    attachments?: AgentAttachment[];
    runStats?: AgentRunStats | null;
  }): StoredMessage {
    const msg: StoredMessage = {
      id: state.nextMsgId++,
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      thinking: params.thinking ?? null,
      callId: params.callId ?? null,
      functionCallsJson: params.functionCalls?.length ? JSON.stringify(params.functionCalls) : null,
      toolEventsJson: serializeToolEventsAndRunStats(params.toolEvents ?? [], params.runStats ?? undefined, params.thinking ?? undefined),
      attachmentsJson: params.attachments?.length ? JSON.stringify(params.attachments) : null,
      runStatsJson: params.runStats ? JSON.stringify(params.runStats) : null,
      createdAt: new Date(),
      pendingActions: [],
    };
    state.messages.push(msg);
    const conv = state.conversations.get(params.conversationId);
    if (conv) conv.updatedAt = new Date();
    return msg;
  },

  rewindFromMessage(conversationId: number, messageId: number): {
    restoredContent: string;
    restoredAttachments: AgentAttachment[];
  } | null {
    const target = state.messages.find(
      (m) => m.conversationId === conversationId && m.id === messageId && m.role === 'user'
    );
    if (!target) return null;
    let restoredAttachments: AgentAttachment[] = [];
    if (target.attachmentsJson) {
      try {
        restoredAttachments = JSON.parse(target.attachmentsJson) as AgentAttachment[];
      } catch {
        restoredAttachments = [];
      }
    }
    state.messages = state.messages.filter(
      (m) => !(m.conversationId === conversationId && m.id >= messageId)
    );
    for (const [aid, pa] of state.pendingActions.entries()) {
      if (pa.conversationId === conversationId && pa.messageId >= messageId) {
        state.pendingActions.delete(aid);
      }
    }
    return { restoredContent: target.content, restoredAttachments };
  },

  createPendingAction(params: {
    conversationId: number;
    messageId: number;
    callId: string;
    toolName: string;
    toolTitle: string;
    args: Record<string, unknown>;
    preview?: Record<string, unknown> | null;
  }): StoredPendingAction {
    const now = new Date();
    const pa: StoredPendingAction = {
      id: state.nextActionId++,
      conversationId: params.conversationId,
      messageId: params.messageId,
      callId: params.callId,
      toolName: params.toolName,
      toolTitle: params.toolTitle,
      argsJson: JSON.stringify(params.args),
      previewJson: params.preview ? JSON.stringify(params.preview) : null,
      status: 'pending',
      resultSummary: null,
      errorMessage: null,
      expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
      createdAt: now,
      updatedAt: now,
    };
    state.pendingActions.set(pa.id, pa);
    const msg = state.messages.find((m) => m.id === params.messageId);
    if (msg) msg.pendingActions.push(pa);
    return pa;
  },

  getPendingAction(actionId: number): StoredPendingAction | null {
    return state.pendingActions.get(actionId) ?? null;
  },

  updatePendingAction(
    actionId: number,
    patch: Partial<Pick<StoredPendingAction, 'status' | 'resultSummary' | 'errorMessage'>>
  ): StoredPendingAction | null {
    const pa = state.pendingActions.get(actionId);
    if (!pa) return null;
    if (patch.status !== undefined) pa.status = patch.status;
    if (patch.resultSummary !== undefined) pa.resultSummary = patch.resultSummary;
    if (patch.errorMessage !== undefined) pa.errorMessage = patch.errorMessage;
    pa.updatedAt = new Date();
    return pa;
  },

  cancelPendingActionsForConversation(conversationId: number): number[] {
    const cancelled: number[] = [];
    for (const pa of state.pendingActions.values()) {
      if (pa.conversationId === conversationId && pa.status === 'pending') {
        pa.status = 'cancelled';
        pa.resultSummary = '新对话已发起，旧待确认项自动取消';
        pa.updatedAt = new Date();
        cancelled.push(pa.id);
      }
    }
    return cancelled;
  },

  listRunStatsMessages(scopeId?: number): Array<{
    id: number;
    conversationId: number;
    conversationTitle: string;
    scopeId: number;
    content: string;
    toolEventsJson: string | null;
    runStats: AgentRunStats;
    createdAt: Date;
  }> {
    const out: Array<{
      id: number;
      conversationId: number;
      conversationTitle: string;
      scopeId: number;
      content: string;
      toolEventsJson: string | null;
      runStats: AgentRunStats;
      createdAt: Date;
    }> = [];
    for (const m of state.messages) {
      if (m.role !== 'assistant' || !m.runStatsJson) continue;
      const conv = state.conversations.get(m.conversationId);
      if (!conv) continue;
      if (scopeId !== undefined && conv.scopeId !== scopeId) continue;
      try {
        const runStats = JSON.parse(m.runStatsJson) as AgentRunStats;
        out.push({
          id: m.id,
          conversationId: conv.id,
          conversationTitle: conv.title,
          scopeId: conv.scopeId,
          content: m.content,
          toolEventsJson: m.toolEventsJson,
          runStats,
          createdAt: m.createdAt,
        });
      } catch {
        // ignore
      }
    }
    return out;
  },
};
