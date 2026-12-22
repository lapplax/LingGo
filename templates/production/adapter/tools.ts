import type { LingGoToolDefinition } from '@/lib/linggo-server';

/**
 * 宿主业务工具注册模板（owned）。
 * - read：只读查询
 * - write：普通写入（建议提供 buildBizOpKey 防止重复提交）
 * - destructive：高风险/破坏性操作（必须生成待确认卡，经 /api/linggo/confirm 确认后执行）
 */
export function getHostLingGoTools(): LingGoToolDefinition[] {
  return [];
}
