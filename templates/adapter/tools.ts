import type { ResponsesFunctionToolSchema } from '@/lib/linggo-core';

export interface LingGoToolExecutionResult {
  ok: boolean;
  outputText: string;
  summary: string;
  writtenToDraft?: boolean;
  inspectImageUrl?: string;
}

export interface LingGoDemoTool {
  name: string;
  title: string;
  description: string;
  risk: 'read' | 'write' | 'destructive';
  schema: ResponsesFunctionToolSchema;
  execute: (args: Record<string, unknown>) => Promise<LingGoToolExecutionResult>;
}

/**
 * 示例工具注册表：
 * - read：只读查询，自动并行执行
 * - write：普通写入，自动顺序执行
 * - destructive：高危操作，自动拦截并弹出「确认执行 / 取消」卡片，经人工确认后再执行
 *
 * 接入新项目时，只需把这里的示例工具替换为你自己的业务工具即可。
 */
export const LINGGO_TOOLS: LingGoDemoTool[] = [
  {
    name: 'workspace_get_summary',
    title: '获取工作区概览',
    description: '读取当前项目的基础状态与时间信息（只读示例工具）',
    risk: 'read',
    schema: {
      type: 'function',
      name: 'workspace_get_summary',
      description: '读取当前工作区的基础状态信息',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    execute: async () => {
      const payload = {
        ok: true,
        project: 'My App',
        serverTime: new Date().toISOString(),
        tips: '你可以在 lib/linggo-adapter/tools.ts 中替换为自己项目的真实业务工具。',
      };
      return {
        ok: true,
        summary: '已读取当前工作区概览',
        outputText: JSON.stringify(payload, null, 2),
      };
    },
  },
  {
    name: 'workspace_save_note',
    title: '保存工作备忘',
    description: '写入一条简短的工作备忘（写工具示例）',
    risk: 'write',
    schema: {
      type: 'function',
      name: 'workspace_save_note',
      description: '保存一条工作备忘记录',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '备忘标题' },
          content: { type: 'string', description: '备忘内容' },
        },
        required: ['title', 'content'],
      },
    },
    execute: async (args) => {
      const title = String(args.title || '未命名备忘');
      return {
        ok: true,
        writtenToDraft: true,
        summary: `已保存备忘「${title}」`,
        outputText: JSON.stringify({ ok: true, saved: { title, content: args.content } }),
      };
    },
  },
  {
    name: 'workspace_delete_record',
    title: '删除指定记录',
    description: '删除一条数据记录（高危工具示例，会触发人工确认弹窗）',
    risk: 'destructive',
    schema: {
      type: 'function',
      name: 'workspace_delete_record',
      description: '删除指定 ID 的数据记录（需要人工确认）',
      parameters: {
        type: 'object',
        properties: {
          recordId: { type: 'string', description: '待删除的记录 ID' },
          reason: { type: 'string', description: '删除原因' },
        },
        required: ['recordId'],
      },
    },
    execute: async (args) => {
      const recordId = String(args.recordId || '');
      return {
        ok: true,
        writtenToDraft: true,
        summary: `已删除记录 ${recordId}`,
        outputText: JSON.stringify({ ok: true, deletedRecordId: recordId }),
      };
    },
  },
];

export function findLingGoTool(name: string): LingGoDemoTool | undefined {
  return LINGGO_TOOLS.find((t) => t.name === name);
}

export function buildSystemPrompt(pageContext?: Record<string, unknown>): string {
  const ctxText = pageContext ? `\n当前页面上下文：${JSON.stringify(pageContext)}` : '';
  return [
    '你是 LingGo（灵构），内嵌在当前工作台中的智能助手。',
    '请使用简洁清晰的中文回答，优先调用已注册的工具获取准确信息，不要编造数据。',
    '当调用高危工具时，系统会自动挂起并请求用户弹窗确认。',
    ctxText,
  ]
    .filter(Boolean)
    .join('\n');
}
