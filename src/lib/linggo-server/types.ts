import type { ActiveAgentRun } from '../linggo-core/run-manager';
import type {
  AgentAttachment,
  AgentConfigStatus,
  AgentConversationSummary,
  AgentMessageView,
  AgentPendingActionPreview,
  AgentPendingActionStatus,
  AgentPendingActionView,
  AgentRunStats,
  AgentToolEvent,
  LingGoActor,
  StoredFunctionCall,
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

export interface LingGoRequestContext<TExtras = Record<string, unknown>> {
  requestId: string;
  actor: LingGoActor;
  scopeId: string;
  requestedScopeId: string | null;
  extras?: TExtras;
  can: (
    permission: LingGoPermission,
    resource?: LingGoPermissionResource
  ) => Promise<boolean> | boolean;
  capabilities?: Partial<LingGoCapabilities>;
}

export type LingGoContextResolver<TExtras = Record<string, unknown>> = (
  request: Request,
  requestedScopeId: string | null
) => Promise<LingGoRequestContext<TExtras>>;

export interface LingGoAuditEvent {
  actorSub: string;
  scopeId: string;
  event: string;
  requestId: string;
  at: string;
  summary?: Record<string, unknown>;
}

export type LingGoAuditCallback = (event: LingGoAuditEvent) => Promise<void> | void;

export interface LingGoConversationListResult {
  items: AgentConversationSummary[];
  nextCursor: string | null;
}

export interface LingGoConversationDetail {
  conversation: AgentConversationSummary;
  messages: AgentMessageView[];
}

export interface BeginChatRunInput {
  conversationId?: number;
  title?: string;
  lastPath?: string;
  runId: string;
  clientRequestId: string;
  requestFingerprint: string;
  userContent: string;
  attachments?: AgentAttachment[];
  pageContext?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  model?: string | null;
}

export interface BeginChatRunResult {
  deduped: boolean;
  conversationId: number;
  title: string;
  runId: string;
  runStatus: string;
  userMessageId: number;
  cancelledPendingActionIds: number[];
}

export interface PendingActionDraftInput {
  callId: string;
  operationId: string;
  toolName: string;
  toolVersion?: string;
  targetRef?: string | null;
  targetVersion?: string | null;
  toolTitle: string;
  args: Record<string, unknown>;
  preview?: AgentPendingActionPreview | null;
  meta?: Record<string, unknown> | null;
  expiresAt: Date;
}

export interface FinishChatRunInput {
  conversationId: number;
  runId: string;
  status: 'completed' | 'failed' | 'aborted';
  assistantContent?: string;
  thinking?: string | null;
  functionCalls?: StoredFunctionCall[];
  toolEvents?: AgentToolEvent[];
  meta?: Record<string, unknown> | null;
  pendingActions?: PendingActionDraftInput[];
  model?: string | null;
  usage?: AgentRunStats | null;
  pricingSnapshot?: Record<string, unknown> | null;
}

export interface FinishChatRunResult {
  assistantMessage: AgentMessageView | null;
  pendingActions: AgentPendingActionView[];
}

export interface AppendLingGoMessageInput {
  conversationId: number;
  runId?: string | null;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  callId?: string | null;
  functionCalls?: StoredFunctionCall[];
  toolEvents?: AgentToolEvent[];
  attachments?: AgentAttachment[];
  thinking?: string | null;
  usage?: AgentRunStats | null;
  meta?: Record<string, unknown> | null;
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
  attachments?: AgentAttachment[];
  thinking?: string | null;
  functionCalls?: StoredFunctionCall[];
  toolEvents?: AgentToolEvent[];
  meta?: Record<string, unknown> | null;
  model?: string | null;
  usage?: AgentRunStats | null;
}

export interface SaveTextChatTurnResult {
  conversationId: number;
  title: string;
  userMessageId: number;
  assistantMessage: AgentMessageView;
}

export interface StoredPendingActionRecord {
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
  args: Record<string, unknown>;
  meta?: Record<string, unknown> | null;
  status: AgentPendingActionStatus;
  resultSummary: string | null;
  errorMessage: string | null;
  expiresAt: Date;
}

export interface ClaimWriteToolExecutionInput {
  conversationId: number;
  runId: string;
  toolCallId?: string | null;
  operationId: string;
  toolName: string;
  targetRef?: string | null;
  bizOpKey: string;
  requestId: string;
}

export interface ClaimPendingActionInput {
  actionId: number;
  operationId: string;
  toolName: string;
  targetRef?: string | null;
  bizOpKey: string;
  requestId: string;
}

export interface CompleteToolExecutionInput {
  operationId: string;
  status: 'succeeded' | 'failed' | 'interrupted';
  receiptId?: string | null;
  sanitizedError?: string | null;
  pendingActionId?: number;
  pendingActionStatus?: 'confirmed' | 'failed' | 'interrupted';
  resultSummary?: string | null;
  errorMessage?: string | null;
}

export interface StoredKvSettingRecord {
  scopeId: string;
  settingKey: string;
  value: string;
  version: number;
  updatedAt: string;
}

export interface SelfUsageItem {
  runId: string;
  conversationId: number;
  conversationTitle?: string | null;
  userPrompt?: string | null;
  status: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs?: number;
  steps?: number;
  toolCount?: number;
  hasError?: boolean;
  estimatedCostUsd: number | null;
  partial: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface WorkspaceUsageSummaryRow {
  dateUtc: string;
  model: string;
  runCount: number;
  partialCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs?: number;
  estimatedCostUsd: number | null;
}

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

  conversationExists?(conversationId: number): Promise<boolean>;

  getRecentMessages?(
    conversationId: number,
    maxTurns: number
  ): Promise<AgentMessageView[]>;

  appendMessage?(
    input: AppendLingGoMessageInput
  ): Promise<AgentMessageView>;

  saveTextChatTurn(
    input: SaveTextChatTurnInput
  ): Promise<SaveTextChatTurnResult>;

  // Phase 2: 生命周期与并发控制
  deleteConversation?(conversationId: number): Promise<boolean>;

  rewindConversation?(
    conversationId: number,
    messageId: number
  ): Promise<{
    restoredContent: string;
    restoredAttachments: AgentAttachment[];
  } | null>;

  beginChatRun?(input: BeginChatRunInput): Promise<BeginChatRunResult>;

  finishChatRun?(input: FinishChatRunInput): Promise<FinishChatRunResult>;

  // Phase 3: 工具执行、确认卡与业务防重
  claimWriteToolExecution?(input: ClaimWriteToolExecutionInput): Promise<{ operationId: string }>;

  getPendingAction?(actionId: number): Promise<StoredPendingActionRecord | null>;

  cancelPendingAction?(actionId: number): Promise<AgentPendingActionView | null>;

  claimPendingAction?(input: ClaimPendingActionInput): Promise<StoredPendingActionRecord>;

  completeToolExecution?(input: CompleteToolExecutionInput): Promise<AgentPendingActionView | null>;

  // Phase 4: 工作区配置（乐观锁）与用量汇总
  getKvSetting?(settingKey: string): Promise<StoredKvSettingRecord | null>;

  putKvSetting?(
    settingKey: string,
    value: string,
    expectedVersion?: number
  ): Promise<StoredKvSettingRecord>;

  getSelfUsage?(params?: { limit?: number; fromDateUtc?: string; toDateUtc?: string }): Promise<SelfUsageItem[]>;

  getWorkspaceUsageSummary?(params?: {
    fromDateUtc?: string;
    toDateUtc?: string;
  }): Promise<WorkspaceUsageSummaryRow[]>;
}

export interface LingGoProductionStore {
  isAvailable(): Promise<boolean> | boolean;
  recoverInterruptedOnStartup?(): Promise<{
    interruptedRuns: number;
    interruptedExecutions: number;
    interruptedActions: number;
  }>;
  forContext<TExtras = Record<string, unknown>>(
    ctx: LingGoRequestContext<TExtras>
  ): LingGoStoreScope;
}

export interface LingGoModelStatusProvider<TExtras = Record<string, unknown>> {
  (ctx: LingGoRequestContext<TExtras>): Promise<AgentConfigStatus> | AgentConfigStatus;
}

export interface LingGoToolExecutionContext<TExtras = Record<string, unknown>> {
  ctx: LingGoRequestContext<TExtras>;
  conversationId: number;
  runId: string | null;
  operationId: string;
  bizOpKey: string;
  signal?: AbortSignal;
}

export type LingGoToolOutcome =
  | { outcome: 'succeeded'; receiptId?: string | null; summary: string }
  | { outcome: 'failed'; message: string }
  | { outcome: 'interrupted'; message: string };

export interface LingGoToolDefinition<TExtras = Record<string, unknown>> {
  name: string;
  title: string;
  description?: string;
  parameters?: Record<string, unknown>;
  risk: 'read' | 'write' | 'destructive';
  requireConfirm?: boolean;
  version?: string;
  buildBizOpKey?: (args: Record<string, unknown>, ctx: LingGoRequestContext<TExtras>) => string;
  resolveTargetRef?: (args: Record<string, unknown>) => string | null;
  verifyTargetVersion?: (
    args: Record<string, unknown>,
    expectedVersion: string | null,
    ctx: LingGoRequestContext<TExtras>
  ) => Promise<boolean> | boolean;
  execute: (
    args: Record<string, unknown>,
    toolCtx: LingGoToolExecutionContext<TExtras>
  ) => Promise<LingGoToolOutcome>;
}

export type LingGoConfirmPolicy<TExtras = Record<string, unknown>> = (
  tool: LingGoToolDefinition<TExtras>,
  args: Record<string, unknown>,
  ctx: LingGoRequestContext<TExtras>
) => Promise<boolean> | boolean;

export interface LingGoToolMiddlewareContext<TExtras = Record<string, unknown>> {
  kind: 'write_tool' | 'confirm';
  ctx: LingGoRequestContext<TExtras>;
  scoped: LingGoStoreScope;
  conversationId: number;
  runId: string | null;
  toolName: string;
  args: Record<string, unknown>;
  pendingAction?: StoredPendingActionRecord;
  decision?: 'confirm' | 'cancel';
  extraReceipt: Record<string, unknown>;
  result?: {
    outcome: 'succeeded' | 'failed' | 'interrupted' | 'cancelled';
    operationId?: string;
    receiptId?: string | null;
    summary?: string | null;
    errorMessage?: string | null;
    action?: AgentPendingActionView | null;
  };
}

export type LingGoExecutionMiddleware<TExtras = Record<string, unknown>> = (
  mwCtx: LingGoToolMiddlewareContext<TExtras>,
  next: () => Promise<void>
) => Promise<void>;

export interface LingGoApprovedConnection {
  id: string;
  label: string;
  apiBaseUrl: string;
  allowedModels: string[];
  resolveApiKey: () => Promise<string> | string;
}

export interface LingGoTextReplyGeneratorInput<TExtras = Record<string, unknown>> {
  ctx: LingGoRequestContext<TExtras>;
  conversationId: number;
  runId: string;
  history: AgentMessageView[];
  userContent: string;
  attachments?: AgentAttachment[];
  pageContext?: Record<string, unknown> | null;
  signal: AbortSignal;
  activeRun?: ActiveAgentRun;
  emitEvent?: (event: string, payload: unknown) => void;
  onTextDelta: (delta: string) => void;
  onThinkingDelta?: (delta: string) => void;
  onToolStart?: (params: { callId: string; toolName: string; title: string }) => void;
  onToolResult?: (event: AgentToolEvent) => void;
  executeWriteTool?: (params: {
    toolName: string;
    args: Record<string, unknown>;
    toolCallId?: string;
  }) => Promise<LingGoToolOutcome & { operationId: string }>;
}

export interface LingGoTextReplyGeneratorResult {
  content: string;
  thinking?: string | null;
  functionCalls?: StoredFunctionCall[];
  toolEvents?: AgentToolEvent[];
  meta?: Record<string, unknown> | null;
  model?: string | null;
  usage?: AgentRunStats | null;
  pendingActions?: PendingActionDraftInput[];
}

export type LingGoTextReplyGenerator<TExtras = Record<string, unknown>> = (
  input: LingGoTextReplyGeneratorInput<TExtras>
) => Promise<LingGoTextReplyGeneratorResult>;
