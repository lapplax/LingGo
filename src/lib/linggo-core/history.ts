import type {
  ResponsesInputContentPart,
  ResponsesInputItem,
} from './responses-client';
import type {
  AgentAttachment,
  AgentMessageView,
  AgentPendingActionView,
  AgentRunStats,
  AgentToolEvent,
  StoredFunctionCall,
} from './types';

export interface StoredAgentMessageRow {
  id: number;
  conversationId: number;
  role: string;
  content: string;
  callId: string | null;
  functionCallsJson: string | null;
  toolEventsJson: string | null;
  attachmentsJson: string | null;
  thinking?: string | null;
  runStatsJson?: string | null;
  metaJson?: string | null;
  createdAt: Date;
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function safeParseRunStats(raw: string | null | undefined): AgentRunStats | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as Record<string, unknown>).model === 'string' &&
      typeof (parsed as Record<string, unknown>).durationMs === 'number'
    ) {
      return parsed as AgentRunStats;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function safeParseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function serializeToolEventsAndRunStats(
  events: AgentToolEvent[],
  runStats?: AgentRunStats,
  thinking?: string
): string {
  const trimmedThinking = thinking?.trim() || undefined;
  if (!runStats && !trimmedThinking) {
    return JSON.stringify(events);
  }
  return JSON.stringify({
    events,
    ...(runStats ? { runStats } : {}),
    ...(trimmedThinking ? { thinking: trimmedThinking } : {}),
  });
}

export function parseToolEventsAndRunStats(raw: string | null | undefined): {
  toolEvents: AgentToolEvent[];
  runStats?: AgentRunStats;
  thinking?: string;
} {
  if (!raw) return { toolEvents: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { toolEvents: parsed as AgentToolEvent[] };
    }
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      const toolEvents = Array.isArray(rec.events) ? (rec.events as AgentToolEvent[]) : [];
      const rs = rec.runStats;
      const runStats =
        rs &&
        typeof rs === 'object' &&
        typeof (rs as Record<string, unknown>).model === 'string' &&
        typeof (rs as Record<string, unknown>).durationMs === 'number'
          ? (rs as AgentRunStats)
          : undefined;
      const thinking =
        typeof rec.thinking === 'string' && rec.thinking.trim()
          ? rec.thinking.trim()
          : undefined;
      return {
        toolEvents,
        ...(runStats ? { runStats } : {}),
        ...(thinking ? { thinking } : {}),
      };
    }
    return { toolEvents: [] };
  } catch {
    return { toolEvents: [] };
  }
}

export function formatFontAttachmentSummary(attachments: AgentAttachment[]) {
  const fonts = attachments.filter((att) => att.kind === 'font' && att.url);
  if (fonts.length === 0) return '';
  return `[本次附带上传字体]\n${fonts.map((att) => `- 文件名：${att.filename}｜URL：${att.url}｜类型：${att.contentType}`).join('\n')}`;
}

export function formatUserMessageWithAttachments(
  content: string,
  attachments: AgentAttachment[],
  visionEnabled: boolean,
  resolveImageUrl?: (att: AgentAttachment) => string | null
): string | ResponsesInputContentPart[] {
  const docAttachments = attachments.filter(
    (att) => att.kind === 'document' && Boolean(att.extractedText)
  );
  const videoAttachments = attachments.filter(
    (att) =>
      att.kind !== 'document' &&
      (att.kind === 'video' || att.contentType.startsWith('video/')) &&
      Boolean(att.url)
  );
  const imageAttachments = attachments.filter(
    (att) =>
      att.kind !== 'document' &&
      att.kind !== 'video' &&
      att.kind !== 'font' &&
      !att.contentType.startsWith('video/') &&
      Boolean(att.url)
  );

  const sections = [content, formatFontAttachmentSummary(attachments)];

  if (imageAttachments.length > 0) {
    sections.push(
      `[本次附带上传图片]\n${imageAttachments
        .map(
          (att) =>
            `- 文件名：${att.filename}｜URL：${att.url}｜类型：${att.contentType}｜大小：${Math.max(1, Math.round(att.size / 1024))}KB`
        )
        .join('\n')}`
    );
  }

  if (videoAttachments.length > 0) {
    sections.push(
      `[本次附带上传视频]\n${videoAttachments
        .map(
          (att) =>
            `- 文件名：${att.filename}｜URL：${att.url}｜类型：${att.contentType}｜大小：${Math.max(1, Math.round(att.size / 1024 / 1024))}MB`
        )
        .join('\n')}`
    );
  }

  for (const doc of docAttachments) {
    const meta = [doc.summary, doc.truncated ? '已截断' : null]
      .filter(Boolean)
      .join(' · ');
    sections.push(
      `[本次附带文档：${doc.filename}${meta ? `（${meta}）` : ''}]\n${doc.extractedText}`
    );
  }

  const combinedText = sections.filter((s) => s.trim().length > 0).join('\n\n').trim();

  if (!visionEnabled || imageAttachments.length === 0) {
    return combinedText;
  }

  const parts: ResponsesInputContentPart[] = [
    { type: 'input_text', text: combinedText },
  ];
  for (const att of imageAttachments) {
    const resolved = resolveImageUrl ? resolveImageUrl(att) : (att.url ?? null);
    if (
      resolved &&
      (resolved.startsWith('https://') ||
        resolved.startsWith('http://') ||
        resolved.startsWith('data:image/'))
    ) {
      parts.push({ type: 'input_image', image_url: resolved });
    }
  }
  return parts.length > 1 ? parts : combinedText;
}

export function buildSlidingWindowInputs(
  rows: ReadonlyArray<StoredAgentMessageRow>,
  options?: {
    maxTurns?: number;
    visionEnabled?: boolean;
    resolveImageUrl?: (att: AgentAttachment) => string | null;
  }
): ResponsesInputItem[] {
  const maxTurns = options?.maxTurns ?? 14;
  const visionEnabled = Boolean(options?.visionEnabled);

  let startIdx = 0;
  let userCount = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role === 'user') {
      userCount++;
      if (userCount >= maxTurns) {
        startIdx = i;
        break;
      }
    }
  }

  const windowRows = rows.slice(startIdx);
  const availableToolCallIds = new Set<string>();
  for (const row of windowRows) {
    if (row.role === 'tool' && row.callId) {
      availableToolCallIds.add(row.callId);
    }
  }

  const emittedFunctionCallIds = new Set<string>();
  const items: ResponsesInputItem[] = [];

  for (const row of windowRows) {
    if (row.role === 'user') {
      const attachments = safeParseJsonArray<AgentAttachment>(row.attachmentsJson);
      items.push({
        type: 'message',
        role: 'user',
        content: formatUserMessageWithAttachments(
          row.content,
          attachments,
          visionEnabled,
          options?.resolveImageUrl
        ),
      });
      continue;
    }

    if (row.role === 'assistant') {
      if (row.content.trim()) {
        items.push({
          type: 'message',
          role: 'assistant',
          content: row.content,
        });
      }
      const calls = safeParseJsonArray<StoredFunctionCall>(row.functionCallsJson);
      for (const call of calls) {
        if (!call.call_id || !call.name) continue;
        if (!availableToolCallIds.has(call.call_id)) continue;
        emittedFunctionCallIds.add(call.call_id);
        items.push({
          type: 'function_call',
          call_id: call.call_id,
          name: call.name,
          arguments: call.arguments || '{}',
        });
      }
      continue;
    }

    if (row.role === 'tool' && row.callId && emittedFunctionCallIds.has(row.callId)) {
      items.push({
        type: 'function_call_output',
        call_id: row.callId,
        output: row.content,
      });
    }
  }

  return items;
}

export function toAgentMessageView<TDiffLine = unknown>(
  row: StoredAgentMessageRow,
  pendingActionsByMessageId: Map<number, AgentPendingActionView<TDiffLine>[]>
): AgentMessageView<TDiffLine> {
  const role: AgentMessageView['role'] =
    row.role === 'user' || row.role === 'tool' ? row.role : 'assistant';
  const parsedToolMeta = parseToolEventsAndRunStats(row.toolEventsJson);
  const thinking =
    typeof row.thinking === 'string' && row.thinking.trim()
      ? row.thinking.trim()
      : parsedToolMeta.thinking;
  const runStats = safeParseRunStats(row.runStatsJson) ?? parsedToolMeta.runStats;
  const meta = safeParseJsonObject(row.metaJson);

  return {
    id: row.id,
    conversationId: row.conversationId,
    role,
    content: row.content,
    callId: row.callId,
    toolEvents: parsedToolMeta.toolEvents,
    attachments: safeParseJsonArray<AgentAttachment>(row.attachmentsJson),
    pendingActions: pendingActionsByMessageId.get(row.id) ?? [],
    ...(thinking ? { thinking } : {}),
    ...(runStats ? { runStats } : {}),
    ...(meta ? { meta } : {}),
    createdAt: row.createdAt.toISOString(),
  };
}
