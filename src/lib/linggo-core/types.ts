export type LingGoDiffLine = object;

export interface AgentAttachment {
  kind?: 'image' | 'video' | 'document' | 'font';
  filename: string;
  url?: string;
  contentType: string;
  size: number;
  extractedText?: string;
  truncated?: boolean;
  summary?: string;
}

export type AgentToolExecutionStatus =
  | 'running'
  | 'completed'
  | 'pending_confirmation'
  | 'error';

export interface AgentToolEvent {
  callId: string;
  operationId?: string;
  toolName: string;
  title: string;
  status: AgentToolExecutionStatus;
  ok?: boolean;
  writtenToDraft?: boolean;
  summary?: string;
  targetKey?: string;
  truncated?: boolean;
  errorMessage?: string;
  pendingActionId?: number;
}

export type AgentPendingActionStatus =
  | 'pending'
  | 'executing'
  | 'confirmed'
  | 'cancelled'
  | 'expired'
  | 'failed'
  | 'interrupted';

export interface AgentPendingActionPreviewItem<TDiffLine = LingGoDiffLine> {
  label: string;
  localeLabel: string | null;
  diffLines: TDiffLine[];
}

export interface AgentPendingActionPreview<TDiffLine = LingGoDiffLine> {
  summary?: string;
  items?: AgentPendingActionPreviewItem<TDiffLine>[];
}

export interface AgentPendingActionView<TDiffLine = LingGoDiffLine> {
  id: number;
  conversationId: number;
  messageId: number;
  callId: string;
  operationId?: string;
  toolName: string;
  toolTitle: string;
  args: Record<string, unknown>;
  status: AgentPendingActionStatus;
  resultSummary?: string | null;
  errorMessage?: string | null;
  writtenToDraft?: boolean;
  preview?: AgentPendingActionPreview<TDiffLine>;
  meta?: Record<string, unknown>;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFunctionCall {
  call_id: string;
  name: string;
  arguments: string;
}

export interface AgentMessageView<TDiffLine = LingGoDiffLine> {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  callId: string | null;
  toolEvents: AgentToolEvent[];
  attachments: AgentAttachment[];
  pendingActions: AgentPendingActionView<TDiffLine>[];
  thinking?: string;
  runStats?: AgentRunStats;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export interface AgentConversationSummary {
  id: number;
  title: string;
  lastPath: string | null;
  createdAt: string;
  updatedAt: string;
  hasPendingAction?: boolean;
  isRunning?: boolean;
}

export interface AgentConfigStatus {
  configured: boolean;
  missing: string[];
  model: string | null;
  visionEnabled: boolean;
  source?: 'database' | 'env' | 'mixed' | 'none';
}

export interface AgentConfigAdminView {
  apiBaseUrl: string;
  model: string;
  visionEnabled: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  source: 'database' | 'env' | 'mixed' | 'none';
  configured: boolean;
  missing: string[];
}

export interface AgentRunStats {
  model: string;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  steps: number;
  /** 同一次服务端执行的唯一标识，用于按步落库时在使用记录里去重 */
  runId?: string;
  /** 标记该条为中间步骤的累计快照；若最终未正常收尾，使用记录会按中断条目展示 */
  partial?: boolean;
}

export interface AgentRuntimeConfig {
  responsesUrl: string;
  apiKey: string;
  model: string;
  visionEnabled: boolean;
}

export interface ResponsesFunctionToolSchema {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict?: boolean;
}

export interface LingGoActor {
  sub: string;
  name?: string | null;
  email?: string | null;
  role?: string;
}

export interface LingGoConfigStoreAdapter {
  isAvailable(): boolean;
  readRawConfig(): Promise<string | null>;
  writeRawConfig(serializedJson: string): Promise<void>;
}

export type AgentStreamEvent<
  TDraftSummary = object,
  TDiffLine = LingGoDiffLine,
> =
  | {
      type: 'meta';
      conversationId: number;
      title: string;
      userMessageId: number;
      runId?: string;
    }
  | {
      type: 'cancelled_pending';
      cancelledActionIds: number[];
    }
  | {
      type: 'text_delta';
      delta: string;
    }
  | {
      type: 'thinking_delta';
      delta: string;
    }
  | {
      type: 'tool_start';
      callId: string;
      toolName: string;
      title: string;
    }
  | {
      type: 'tool_result';
      event: AgentToolEvent;
    }
  | {
      type: 'pending_action';
      action: AgentPendingActionView<TDiffLine>;
    }
  | {
      type: 'client_verify_request';
      requestId: string;
      previewUrl: string;
      target: string;
      viewport?: 'pc' | 'mobile';
      captureScreenshot: boolean;
      testInteractions: boolean;
    }
  | {
      type: 'custom';
      event: string;
      payload: unknown;
      seq?: number;
    }
  | {
      type: 'done';
      assistantMessage: AgentMessageView<TDiffLine>;
      messages?: AgentMessageView<TDiffLine>[];
      draftWritten: boolean;
      draftSummary?: TDraftSummary;
      runStats?: AgentRunStats;
    }
  | {
      type: 'error';
      message: string;
      code?: string;
    };

export type SequencedAgentStreamEvent<
  TDraftSummary = object,
  TDiffLine = LingGoDiffLine,
> = AgentStreamEvent<TDraftSummary, TDiffLine> & {
  seq?: number;
};
