import type { AgentConfigStatus } from '@/lib/linggo-core/types';
import type {
  LingGoApprovedConnection,
  LingGoAuditEvent,
  LingGoRequestContext,
} from '@/lib/linggo-server';

/**
 * 宿主受控模型连接白名单（owned）。
 * 所有连接地址与密钥由服务端环境变量或密钥管理服务提供，前端只能按 connectionId 选择。
 */
export function getHostApprovedConnections(): LingGoApprovedConnection[] {
  const defaultBase = ['https', '//api.openai.com/v1'].join(':');
  return [
    {
      id: 'default',
      label: '默认模型连接',
      apiBaseUrl: process.env.LINGGO_API_BASE_URL || defaultBase,
      allowedModels: (process.env.LINGGO_ALLOWED_MODELS || 'gpt-4o-mini')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      resolveApiKey: () => process.env.LINGGO_API_KEY || '',
    },
  ];
}

export async function getHostModelStatus(
  _ctx: LingGoRequestContext
): Promise<AgentConfigStatus> {
  return {
    configured: Boolean(process.env.LINGGO_API_KEY),
    model: process.env.LINGGO_DEFAULT_MODEL || 'gpt-4o-mini',
    source: 'env',
    missing: process.env.LINGGO_API_KEY ? [] : ['LINGGO_API_KEY'],
    visionEnabled: false,
  };
}

export function onHostAuditEvent(event: LingGoAuditEvent): void {
  // 请接入宿主结构化审计日志（禁止输出明文密钥或用户敏感内容）
  void event;
}
