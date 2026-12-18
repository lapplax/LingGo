import type { ResponsesFunctionToolSchema } from '@/lib/linggo-core';
import { linggoStore } from './store';
import { createVisionLocateTools } from './addons/vision-locate/tool';
import { createVisionDiffTools } from './addons/vision-diff/tool';
import { createImageTools } from './addons/image-tools/tool';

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

const BASE_TOOLS: LingGoDemoTool[] = [
  {
    name: 'showcase_get_status',
    title: '查询展厅状态与落库数据',
    description: '读取 LingGo 展厅的 SQLite 持久化状态、已保存备忘列表与已启用能力清单（只读）',
    risk: 'read',
    schema: {
      type: 'function',
      name: 'showcase_get_status',
      description: '读取展厅当前状态与 SQLite 备忘列表',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      const notes = linggoStore.listDemoNotes();
      const conversations = linggoStore.listConversations(1);
      const payload = {
        ok: true,
        storage: 'SQLite (demo/.data/linggo-demo.sqlite)',
        version: 'v1.4.1',
        conversationCount: conversations.length,
        noteCount: notes.length,
        notes,
        addonsEnabledInAgent: ['vision-locate', 'vision-diff', 'image-tools', 'doc-parser'],
        serverTime: new Date().toISOString(),
      };
      return {
        ok: true,
        summary: `已读取展厅状态（${conversations.length} 个会话，${notes.length} 条备忘）`,
        outputText: JSON.stringify(payload, null, 2),
      };
    },
  },
  {
    name: 'showcase_save_note',
    title: '保存展厅备忘（落库 SQLite）',
    description: '向本地 SQLite 写入一条展厅备忘，用于验证 Agent 写入工具与持久化效果',
    risk: 'write',
    schema: {
      type: 'function',
      name: 'showcase_save_note',
      description: '保存一条展厅备忘记录到 SQLite',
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
      const title = String(args.title || '未命名备忘').trim();
      const content = String(args.content || '').trim();
      const saved = linggoStore.addDemoNote(title, content);
      return {
        ok: true,
        writtenToDraft: true,
        summary: `已写入 SQLite 备忘「${saved.title}」(#${saved.id})`,
        outputText: JSON.stringify({ ok: true, saved }, null, 2),
      };
    },
  },
  {
    name: 'showcase_clear_notes',
    title: '清空展厅备忘（高危确认演示）',
    description: '清空 SQLite 中的全部展厅备忘（高危工具，会自动拦截并弹出人工确认卡片）',
    risk: 'destructive',
    schema: {
      type: 'function',
      name: 'showcase_clear_notes',
      description: '清空全部展厅备忘记录（需要人工确认）',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: '清空原因' },
        },
      },
    },
    execute: async (args) => {
      const removed = linggoStore.clearDemoNotes();
      return {
        ok: true,
        writtenToDraft: true,
        summary: `已清空 ${removed} 条展厅备忘`,
        outputText: JSON.stringify({ ok: true, removed, reason: args.reason || '' }, null, 2),
      };
    },
  },
];

export const LINGGO_TOOLS: LingGoDemoTool[] = [
  ...BASE_TOOLS,
  ...createVisionLocateTools(),
  ...createVisionDiffTools(),
  ...createImageTools(),
];

export function findLingGoTool(name: string): LingGoDemoTool | undefined {
  return LINGGO_TOOLS.find((t) => t.name === name);
}

export function buildSystemPrompt(pageContext?: Record<string, unknown>): string {
  const ctxText = pageContext ? `
当前展厅上下文：${JSON.stringify(pageContext)}` : '';
  return [
    '你是 LingGo（灵构），当前运行在 LingGo 官方全能力展示站中。',
    '请使用简洁清晰的中文回答，优先调用已注册工具（包括展厅 SQLite 备忘工具、看图裁图、像素比对和切图定位工具）。',
    '调用高危工具时会自动挂起并由用户弹窗确认。',
    ctxText,
  ]
    .filter(Boolean)
    .join('\n');
}
