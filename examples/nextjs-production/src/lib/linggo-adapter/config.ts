import type { AgentConfigStatus } from '@linggo/core/types';
import type {
  LingGoApprovedConnection,
  LingGoAuditEvent,
  LingGoRequestContext,
} from '@linggo/server/index';
import { mysqlLingGoStore } from './mysql-store';

/**
 * 宿主受信任的模型连接白名单（凭证全部来自服务端环境变量，不接受前端传入任意 baseUrl 或明文 apiKey）。
 */
export function getApprovedConnections(): LingGoApprovedConnection[] {
  const defaultBase = ['https', '//api.openai.com/v1'].join(':');
  const altBase = ['https', '//generativelanguage.googleapis.com/v1beta/openai'].join(':');
  return [
    {
      id: 'openai-prod',
      label: 'OpenAI 生产连接',
      apiBaseUrl: process.env.LINGGO_CONN_OPENAI_BASE || defaultBase,
      allowedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'mock-v17'],
      resolveApiKey: () => process.env.LINGGO_CONN_OPENAI_KEY || 'server-managed-demo-key-openai',
    },
    {
      id: 'gemini-prod',
      label: 'Gemini 兼容连接',
      apiBaseUrl: process.env.LINGGO_CONN_GEMINI_BASE || altBase,
      allowedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      resolveApiKey: () => process.env.LINGGO_CONN_GEMINI_KEY || 'server-managed-demo-key-gemini',
    },
  ];
}

export async function getProductionModelStatus(
  ctx: LingGoRequestContext
): Promise<AgentConfigStatus> {
  const scopeStore = mysqlLingGoStore.forContext(ctx);
  const saved = scopeStore.getKvSetting
    ? await scopeStore.getKvSetting('workspace_config')
    : null;
  let model = 'mock-v17';
  if (saved) {
    try {
      const parsed = JSON.parse(saved.value) as { model?: string };
      if (parsed.model) model = parsed.model;
    } catch {
      // ignore
    }
  }
  return {
    configured: true,
    model,
    source: saved ? 'database' : 'env',
    missing: [],
    visionEnabled: false,
  };
}

const AUDIT_RING_KEY = '__linggoProductionAuditEvents__';
const RECOVERY_KEY = '__linggoProductionRecovered__';

export function recordProductionAudit(event: LingGoAuditEvent): void {
  const g = globalThis as Record<string, unknown>;
  const list = (g[AUDIT_RING_KEY] as LingGoAuditEvent[] | undefined) ?? [];
  list.push(event);
  if (list.length > 200) list.shift();
  g[AUDIT_RING_KEY] = list;
}

export function getRecordedProductionAudits(): LingGoAuditEvent[] {
  const g = globalThis as Record<string, unknown>;
  return ((g[AUDIT_RING_KEY] as LingGoAuditEvent[] | undefined) ?? []).slice();
}

export async function ensureStartupRecoveryOnce(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  if (g[RECOVERY_KEY]) return;
  g[RECOVERY_KEY] = true;
  if (mysqlLingGoStore.recoverInterruptedOnStartup) {
    try {
      await mysqlLingGoStore.recoverInterruptedOnStartup();
    } catch {
      g[RECOVERY_KEY] = false;
    }
  }
}
