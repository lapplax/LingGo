import type {
  AgentConfigStatus,
  AgentConversationSummary,
  AgentMessageView,
  AgentRunStats,
  LingGoActor,
} from '../linggo-core/types';

export type LingGoPermission =
  | 'agent:use'
  | 'agent:chat'
  | 'agent:conversation:delete'
  | 'agent:config:read'
  | 'agent:config:write'
  | 'agent:config:test'
  | 'agent:usage:read_self'
  | 'agent:usage:read_workspace'
  | 'agent:usage:write_rates'
  | 'agent:tool:execute';

export interface LingGoPermissionResource {
  toolName?: string;
  targetRef?: string;
}

export interface LingGoCapabilities {
  canChat: boolean;
  canDeleteConversation: boolean;
  canReadConfig: boolean;
  canWriteConfig: boolean;
  canTestConfig: boolean;
  canReadWorkspaceUsage: boolean;
  canWriteRates: boolean;
}

export interface LingGoRequestContext {
  requestId: string;
  actor: LingGoActor;
  /** 宿主按可信租户与成员关系解析出的全库唯一内部工作区标识 */
  scopeId: string;
  /** 请求中显式传入并已规范化的原始工作区标识（未传时为 null） */
  requestedScopeId: string | null;
  can: (
    permission: LingGoPermission,
    resource?: LingGoPermissionResource
  ) => Promise<boolean> | boolean;
  capabilities?: Partial<LingGoCapabilities>;
}

export type LingGoContextResolver = (
  request: Request,
  requestedScopeId: string | null
) => Promise<LingGoRequestContext>;

export interface LingGoConversationListResult {
  items: AgentConversationSummary[];
  nextCursor: string | null;
}

export interface LingGoConversationDetail {
  conversation: AgentConversationSummary;
  messages: AgentMessageView[];
}

export interface SaveTextChatTurnInput {
  conversationId?: number;
  title?: string;
  lastPath?: string;
  runId: string;
  clientRequestId: string;
  requestFingerprint: string;
  userContent: string;
  assistantContent: string;
  model?: string | null;
  usage?: AgentRunStats | null;
}

export interface SaveTextChatTurnResult {
  conversationId: number;
  title: string;
  userMessageId: number;
  assistantMessage: AgentMessageView;
}

/**
 * 绑定到单次可信请求上下文（ctx.actor.sub + ctx.scopeId）的异步仓储作用域。
 * 所有查询与写入必须在服务端强制附加 scopeId 与 ownerSub 条件。
 */
export interface LingGoStoreScope {
  listConversations(params?: {
    limit?: number;
    cursor?: string | null;
  }): Promise<LingGoConversationListResult>;

  createConversation(params?: {
    title?: string;
    lastPath?: string;
  }): Promise<AgentConversationSummary>;

  getConversationDetail(
    conversationId: number
  ): Promise<LingGoConversationDetail | null>;

  saveTextChatTurn(
    input: SaveTextChatTurnInput
  ): Promise<SaveTextChatTurnResult>;
}

export interface LingGoProductionStore {
  isAvailable(): Promise<boolean> | boolean;
  forContext(ctx: LingGoRequestContext): LingGoStoreScope;
}

export interface LingGoModelStatusProvider {
  (ctx: LingGoRequestContext): Promise<AgentConfigStatus> | AgentConfigStatus;
}

export interface LingGoTextReplyGeneratorInput {
  ctx: LingGoRequestContext;
  conversationId: number | null;
  history: AgentMessageView[];
  userContent: string;
  signal: AbortSignal;
  onTextDelta: (delta: string) => void;
}

export interface LingGoTextReplyGeneratorResult {
  content: string;
  model?: string | null;
  usage?: AgentRunStats | null;
}

export type LingGoTextReplyGenerator = (
  input: LingGoTextReplyGeneratorInput
) => Promise<LingGoTextReplyGeneratorResult>;
