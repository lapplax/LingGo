import type React from 'react';
import type {
  AgentAttachment,
  AgentConfigAdminView,
  AgentConfigStatus,
  AgentConversationSummary,
  AgentMessageView,
  AgentPendingActionView,
  AgentRunStats,
  AgentStreamEvent,
  AgentToolEvent,
} from '@/lib/linggo-core/types';

export type {
  AgentAttachment,
  AgentConfigAdminView,
  AgentConfigStatus,
  AgentConversationSummary,
  AgentMessageView,
  AgentPendingActionView,
  AgentRunStats,
  AgentStreamEvent,
  AgentToolEvent,
};

export type LingGoSettingsTab = 'model' | 'billing' | 'history' | 'preferences';
export type LingGoThemeKey = 'mtai' | 'blue' | 'teal' | 'gold';
export type LingGoFontSizeKey = 'sm' | 'md' | 'lg' | 'xl';
export type LingGoCurrencyMode = 'cny' | 'usd';

export interface LingGoUsageSummary {
  totalRuns: number;
  totalConversations: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalDurationMs: number;
  avgDurationMs: number;
  totalSteps?: number;
  totalToolCalls: number;
  estimatedCostUsd: number;
  usdToCny?: number;
}

export interface LingGoUsageByModel {
  model: string;
  runs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgDurationMs?: number;
  estimatedCostUsd: number;
  inputPer1M: number;
  outputPer1M: number;
  isCustomRate: boolean;
  isDefaultFallback: boolean;
}

export interface LingGoUsageDailyPoint {
  date: string;
  runs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface LingGoUsageRecord {
  id: number | string;
  conversationId: number;
  conversationTitle: string;
  userPrompt?: string | null;
  siteId: number | string;
  siteName: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  steps: number;
  toolCount: number;
  estimatedCostUsd: number;
  createdAt: string;
  preview: string;
  interrupted?: boolean;
  hasError?: boolean;
  errorCount?: number;
}

export interface LingGoWelcomeCardConfig {
  codeLabel?: string;
  studioLabel?: string;
  title: string;
  items: Array<[string, string]>;
  quickPrompts: string[];
}

export interface LingGoPendingActionDescription {
  title: string;
  summary: string;
  confirmLabel: string;
  details: Array<{ label: string; value: string }>;
}

export interface LingGoClientVerifyRequest {
  requestId: string;
  previewUrl: string;
  target: string;
  viewport?: 'pc' | 'mobile';
  captureScreenshot: boolean;
  testInteractions: boolean;
}

export interface LingGoUploadRuleResult {
  kind: 'image' | 'video' | 'document' | 'font';
  folder?: string;
  historyKey?: string;
  contentType?: string;
  error?: string;
}

export interface LingGoDrawerHandle {
  sendMessage: (text: string, attachments?: AgentAttachment[]) => Promise<void>;
  setInput: (text: string) => void;
  setAttachments: React.Dispatch<React.SetStateAction<AgentAttachment[]>>;
  openDrawer: () => void;
}
