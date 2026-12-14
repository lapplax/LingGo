import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type {
  AgentMessage,
  AgentTool,
  StreamFn,
} from '@earendil-works/pi-agent-core';
import {
  PI_ATTRIBUTION,
  createAssistantMessageEventStream,
  type Api,
  type AssistantMessage,
  type ImageContent,
  type JsonObject,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type TextContent,
  type ToolCall,
  type ToolResultMessage,
  type TranscriptContext,
  type Usage,
  type UserMessage,
} from '@earendil-works/pi-ai';
import { streamSimple as piStreamSimpleOpenAIResponses } from '@earendil-works/pi-ai/api/openai-responses';
import {
  formatFontAttachmentSummary,
  safeParseJsonArray,
  type StoredAgentMessageRow,
} from './history';
import type {
  ResponsesInputContentPart,
  ResponsesInputItem,
} from './responses-client';
import type {
  AgentAttachment,
  AgentRuntimeConfig,
  ResponsesFunctionToolSchema,
  StoredFunctionCall,
} from './types';

export function createZeroUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
    },
  };
}

export function buildPiModel(runtimeConfig: AgentRuntimeConfig): Model<'openai-responses'> {
  const baseUrl = runtimeConfig.responsesUrl.replace(/\/responses\/?$/, '');
  return {
    id: runtimeConfig.model,
    name: runtimeConfig.model,
    api: 'openai-responses',
    provider: 'openai',
    baseUrl,
    reasoning: false,
    input: runtimeConfig.visionEnabled ? ['text', 'image'] : ['text'],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow: 128_000,
    maxTokens: 16_384,
  };
}

function toImageDataUri(img: ImageContent): string {
  if (
    img.data.startsWith('http://') ||
    img.data.startsWith('https://') ||
    img.data.startsWith('data:')
  ) {
    return img.data;
  }
  return `data:${img.mimeType || 'image/jpeg'};base64,${img.data}`;
}

function parseBase64DataUri(raw: string): { mimeType: string; data: string } | null {
  if (!raw.startsWith('data:')) return null;
  const commaIdx = raw.indexOf(',');
  if (commaIdx <= 5) return null;
  const header = raw.slice(5, commaIdx);
  if (!header.endsWith(';base64')) return null;
  const mimeType = header.slice(0, -';base64'.length).trim();
  if (!mimeType) return null;
  return { mimeType, data: raw.slice(commaIdx + 1) };
}

function parseDataUriOrRaw(urlOrData: string, fallbackMime = 'image/png'): ImageContent {
  const parsed = parseBase64DataUri(urlOrData);
  if (parsed) {
    return {
      type: 'image',
      mimeType: parsed.mimeType || fallbackMime,
      data: parsed.data,
    };
  }
  return {
    type: 'image',
    mimeType: fallbackMime,
    data: urlOrData,
  };
}

function parseJsonArgsSafe(rawArgs: string): Record<string, unknown> {
  if (!rawArgs || !rawArgs.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(rawArgs);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function formatUserRowContentForPi(
  content: string,
  attachments: AgentAttachment[],
  visionEnabled: boolean,
  resolveImageUrl?: (att: AgentAttachment) => string | null
): string | (TextContent | ImageContent)[] {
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

  const parts: (TextContent | ImageContent)[] = [{ type: 'text', text: combinedText }];
  for (const att of imageAttachments) {
    const resolved = resolveImageUrl ? resolveImageUrl(att) : (att.url ?? null);
    if (
      resolved &&
      (resolved.startsWith('https://') ||
        resolved.startsWith('http://') ||
        resolved.startsWith('data:image/'))
    ) {
      parts.push(
        parseDataUriOrRaw(
          resolved,
          att.contentType.startsWith('image/') ? att.contentType : 'image/png'
        )
      );
    }
  }
  return parts.length > 1 ? parts : combinedText;
}

export function buildPiUserMessageFromRow(
  row: StoredAgentMessageRow,
  options?: {
    visionEnabled?: boolean;
    resolveImageUrl?: (att: AgentAttachment) => string | null;
  }
): UserMessage {
  const attachments = safeParseJsonArray<AgentAttachment>(row.attachmentsJson);
  return {
    role: 'user',
    content: formatUserRowContentForPi(
      row.content,
      attachments,
      Boolean(options?.visionEnabled),
      options?.resolveImageUrl
    ),
    timestamp: row.createdAt.getTime(),
  };
}

export function convertStoredRowsToPiMessages(
  rows: ReadonlyArray<StoredAgentMessageRow>,
  model: Model<Api>,
  options?: {
    maxTurns?: number;
    visionEnabled?: boolean;
    resolveImageUrl?: (att: AgentAttachment) => string | null;
  }
): AgentMessage[] {
  const maxTurns = options?.maxTurns ?? 10;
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
  const toolNameByCallId = new Map<string, string>();
  for (const row of windowRows) {
    if (row.role === 'tool' && row.callId) {
      availableToolCallIds.add(row.callId);
    }
  }

  const emittedCallIds = new Set<string>();
  const messages: AgentMessage[] = [];

  for (const row of windowRows) {
    if (row.role === 'user') {
      messages.push(buildPiUserMessageFromRow(row, options));
      continue;
    }

    if (row.role === 'assistant') {
      const blocks: AssistantMessage['content'] = [];
      if (row.content.trim()) {
        blocks.push({ type: 'text', text: row.content });
      }
      const calls = safeParseJsonArray<StoredFunctionCall>(row.functionCallsJson);
      for (const call of calls) {
        if (!call.call_id || !call.name) continue;
        if (!availableToolCallIds.has(call.call_id)) continue;
        emittedCallIds.add(call.call_id);
        toolNameByCallId.set(call.call_id, call.name);
        blocks.push({
          type: 'toolCall',
          id: call.call_id,
          name: call.name,
          arguments: parseJsonArgsSafe(call.arguments || '{}') as JsonObject,
        });
      }
      if (blocks.length > 0) {
        messages.push({
          role: 'assistant',
          content: blocks,
          api: model.api,
          provider: model.provider,
          model: model.id,
          usage: createZeroUsage(),
          stopReason: blocks.some((b) => b.type === 'toolCall') ? 'toolUse' : 'stop',
          timestamp: row.createdAt.getTime(),
        });
      }
      continue;
    }

    if (row.role === 'tool' && row.callId && emittedCallIds.has(row.callId)) {
      const tr: ToolResultMessage = {
        role: 'toolResult',
        toolCallId: row.callId,
        toolName: toolNameByCallId.get(row.callId) || 'tool',
        content: [{ type: 'text', text: row.content }],
        isError: false,
        timestamp: row.createdAt.getTime(),
      };
      messages.push(tr);
    }
  }

  return messages;
}

export function convertPiMessagesToResponsesInput(
  messages: ReadonlyArray<Message>
): ResponsesInputItem[] {
  const input: ResponsesInputItem[] = [];
  let pendingToolImages: Array<{ toolName: string; parts: ResponsesInputContentPart[] }> = [];

  const flushPendingToolImages = () => {
    if (pendingToolImages.length === 0) return;
    const allImageParts: ResponsesInputContentPart[] = [];
    const names: string[] = [];
    for (const item of pendingToolImages) {
      names.push(item.toolName);
      allImageParts.push(...item.parts);
    }
    input.push({
      type: 'message',
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: `[系统看图注入] 工具 ${Array.from(new Set(names)).join('、')} 已加载高清视觉图，请直接对照此图进行 1:1 拼装与视觉校准。`,
        },
        ...allImageParts,
      ],
    });
    pendingToolImages = [];
  };

  for (const msg of messages) {
    if (msg.role === 'system') continue;

    if (msg.role !== 'toolResult') {
      flushPendingToolImages();
    }

    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        input.push({ type: 'message', role: 'user', content: msg.content });
      } else {
        const parts: ResponsesInputContentPart[] = [];
        for (const p of msg.content) {
          if (p.type === 'text') {
            parts.push({ type: 'input_text', text: p.text });
          } else if (p.type === 'image') {
            parts.push({ type: 'input_image', image_url: toImageDataUri(p) });
          }
        }
        input.push({
          type: 'message',
          role: 'user',
          content: parts.length > 0 ? parts : '',
        });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      const textChunks: string[] = [];
      const toolCalls: ToolCall[] = [];
      for (const block of msg.content) {
        if (block.type === 'text' && block.text) {
          textChunks.push(block.text);
        } else if (block.type === 'toolCall') {
          toolCalls.push(block);
        }
      }
      if (textChunks.length > 0) {
        input.push({
          type: 'message',
          role: 'assistant',
          content: textChunks.join(''),
        });
      }
      for (const tc of toolCalls) {
        input.push({
          type: 'function_call',
          call_id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.arguments ?? {}),
        });
      }
      continue;
    }

    if (msg.role === 'toolResult') {
      const textChunks: string[] = [];
      const imageParts: ResponsesInputContentPart[] = [];
      for (const part of msg.content) {
        if (part.type === 'text') {
          textChunks.push(part.text);
        } else if (part.type === 'image') {
          imageParts.push({
            type: 'input_image',
            image_url: toImageDataUri(part),
          });
        }
      }
      input.push({
        type: 'function_call_output',
        call_id: msg.toolCallId,
        output: textChunks.join('\n') || '{}',
      });
      if (imageParts.length > 0) {
        pendingToolImages.push({
          toolName: msg.toolName,
          parts: imageParts,
        });
      }
    }
  }

  flushPendingToolImages();
  return input;
}

export interface LingGoVisionErrorEvent {
  endpoint: string;
  httpStatus?: number;
  errorCode?: string;
  message: string;
  error?: unknown;
  context?: Record<string, unknown>;
}

async function resolveInspectImageContent(
  imageUrl: string
): Promise<ImageContent | null> {
  if (imageUrl.startsWith('https://') || imageUrl.startsWith('http://')) {
    try {
      const resp = await fetch(imageUrl);
      if (!resp.ok) return null;
      const rawBuf = Buffer.from(await resp.arrayBuffer());
      const jpegBuf = await sharp(rawBuf)
        .resize({ width: 1600, withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return {
        type: 'image',
        data: jpegBuf.toString('base64'),
        mimeType: 'image/jpeg',
      };
    } catch {
      return null;
    }
  }
  if (imageUrl.startsWith('/uploads/') || imageUrl.startsWith('/images/')) {
    try {
      const publicDir = path.resolve(process.cwd(), 'public');
      const absPath = path.resolve(publicDir, imageUrl.replace(/^\/+/, ''));
      if (!absPath.startsWith(publicDir + path.sep)) return null;
      const rawBuf = fs.readFileSync(absPath);
      const jpegBuf = await sharp(rawBuf)
        .resize({ width: 1600, withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return {
        type: 'image',
        data: jpegBuf.toString('base64'),
        mimeType: 'image/jpeg',
      };
    } catch {
      return null;
    }
  }
  return null;
}

async function compressImageBufferToJpegContent(
  rawBuf: Buffer,
  onVisionError?: (event: LingGoVisionErrorEvent) => void,
  sourceUrl?: string
): Promise<ImageContent | null> {
  try {
    const jpegBuf = await sharp(rawBuf)
      .resize({ width: 1600, withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    return { type: 'image', mimeType: 'image/jpeg', data: jpegBuf.toString('base64') };
  } catch (err) {
    console.warn('[linggo-core] 图片压缩转换失败，已跳过视觉注入:', err instanceof Error ? err.message : err);
    onVisionError?.({
      endpoint: 'pi-runtime:compressImage',
      error: err,
      message: `图片压缩转换失败，已跳过视觉注入：${err instanceof Error ? err.message : String(err)}`,
      context: { sourceUrl: sourceUrl ?? null, byteLength: rawBuf.byteLength },
    });
    return null;
  }
}

async function ensureBase64ImageContent(
  img: ImageContent,
  onVisionError?: (event: LingGoVisionErrorEvent) => void
): Promise<ImageContent | null> {
  const raw = (img.data || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:')) {
    const parsed = parseBase64DataUri(raw);
    if (!parsed) return null;
    if (Buffer.byteLength(parsed.data, 'base64') > 2 * 1024 * 1024) {
      return compressImageBufferToJpegContent(Buffer.from(parsed.data, 'base64'), onVisionError);
    }
    return { type: 'image', mimeType: parsed.mimeType || img.mimeType || 'image/jpeg', data: parsed.data };
  }
  if (raw.startsWith('https://') || raw.startsWith('http://')) {
    try {
      const resp = await fetch(raw);
      if (!resp.ok) {
        console.warn(`[linggo-core] 无法拉取远程图片附件 (HTTP ${resp.status})，已跳过视觉注入:`, raw);
        onVisionError?.({
          httpStatus: resp.status,
          endpoint: 'pi-runtime:fetchImage',
          errorCode: `HTTP_${resp.status}`,
          message: `无法拉取远程图片附件 (HTTP ${resp.status})，已跳过视觉注入`,
          context: {
            imageUrl: raw,
            status: resp.status,
            statusText: resp.statusText,
            ossEc: resp.headers.get('x-oss-ec'),
          },
        });
        return null;
      }
      const rawBuf = Buffer.from(await resp.arrayBuffer());
      return compressImageBufferToJpegContent(rawBuf, onVisionError, raw);
    } catch (err) {
      console.warn('[linggo-core] 拉取远程图片附件异常，已跳过视觉注入:', raw, err instanceof Error ? err.message : err);
      onVisionError?.({
        endpoint: 'pi-runtime:fetchImage',
        error: err,
        message: `拉取远程图片附件异常，已跳过视觉注入：${err instanceof Error ? err.message : String(err)}`,
        context: { imageUrl: raw },
      });
      return null;
    }
  }
  if (raw.startsWith('/uploads/') || raw.startsWith('/images/')) {
    return resolveInspectImageContent(raw);
  }
  if (Buffer.byteLength(raw, 'base64') > 2 * 1024 * 1024) {
    return compressImageBufferToJpegContent(Buffer.from(raw, 'base64'), onVisionError);
  }
  return img;
}

async function normalizeTranscriptImagesForPi(
  context: TranscriptContext,
  onVisionError?: (event: LingGoVisionErrorEvent) => void
): Promise<TranscriptContext> {
  const nextMessages: Message[] = await Promise.all(
    context.messages.map(async (msg) => {
      if ((msg.role === 'user' || msg.role === 'toolResult') && Array.isArray(msg.content)) {
        const hasImage = msg.content.some((p) => p.type === 'image');
        if (!hasImage) return msg;
        const resolvedParts = await Promise.all(
          msg.content.map((p) =>
            p.type === 'image' ? ensureBase64ImageContent(p, onVisionError) : Promise.resolve(p)
          )
        );
        const nextContent = resolvedParts.filter(
          (p): p is TextContent | ImageContent => p !== null
        );
        return { ...msg, content: nextContent } as Message;
      }
      return msg;
    })
  );
  return { ...context, messages: nextMessages };
}

export function createLingGoResponsesStreamFn(params: {
  runtimeConfig: AgentRuntimeConfig;
  instructions: string;
  tools: ResponsesFunctionToolSchema[];
  sessionId?: string;
  onVisionError?: (event: LingGoVisionErrorEvent) => void;
}): StreamFn {
  return (model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) => {
    const outer = createAssistantMessageEventStream();
    const startedAt = Date.now();

    void (async () => {
      try {
        const normalizedContext = await normalizeTranscriptImagesForPi(
          context,
          params.onVisionError
        );
        const nativeStream = piStreamSimpleOpenAIResponses(
          model as Model<'openai-responses'>,
          normalizedContext,
          {
            ...options,
            apiKey: options?.apiKey || params.runtimeConfig.apiKey,
            ...(params.sessionId && !options?.sessionId ? { sessionId: params.sessionId } : {}),
            identity: {
              attribution: PI_ATTRIBUTION,
            },
            headers: {
              ...(options?.headers ?? {}),
              originator: 'pi',
              'X-Title': 'pi',
            },
            maxRetries: 2,
            timeoutMs: 180_000,
          }
        );
        for await (const event of nativeStream) {
          outer.push(event);
        }
      } catch (err) {
        const isAbort =
          options?.signal?.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        const reason = isAbort ? 'aborted' : 'error';
        const errorMsg: AssistantMessage = {
          role: 'assistant',
          content: [],
          api: model.api,
          provider: model.provider,
          model: model.id,
          usage: createZeroUsage(),
          stopReason: reason,
          errorMessage: isAbort
            ? '请求已中止'
            : err instanceof Error
              ? err.message
              : 'AI 对话处理失败',
          timestamp: startedAt,
        };
        outer.push({ type: 'error', reason, error: errorMsg });
      } finally {
        outer.end();
      }
    })();

    return outer;
  };
}

export interface LingGoPiToolSpec<TOutcome extends { ok: boolean; outputText: string; inspectImageUrl?: string }> {
  name: string;
  title: string;
  description: string;
  risk: 'read' | 'write' | 'destructive' | string;
  schema?: ResponsesFunctionToolSchema;
  execute: (rawArgs: unknown) => Promise<TOutcome>;
}

export function buildLingGoPiTools<
  TOutcome extends { ok: boolean; outputText: string; inspectImageUrl?: string },
>(params: {
  tools: ReadonlyArray<LingGoPiToolSpec<TOutcome>>;
  visionEnabled: boolean;
}): AgentTool<any, TOutcome>[] {
  return params.tools.map((tool) => ({
    name: tool.name,
    label: tool.title,
    description: tool.schema?.description || `${tool.title}：${tool.description}`,
    parameters: tool.schema?.parameters || { type: 'object', properties: {} },
    executionMode: tool.risk === 'read' ? 'parallel' : 'sequential',
    execute: async (_toolCallId, rawArgs) => {
      const outcome = await tool.execute(rawArgs);
      const content: (TextContent | ImageContent)[] = [
        { type: 'text', text: outcome.outputText },
      ];
      if (outcome.ok && outcome.inspectImageUrl && params.visionEnabled) {
        const img = await resolveInspectImageContent(outcome.inspectImageUrl);
        if (img) {
          content.push(img);
        }
      }
      return {
        content,
        details: outcome,
        isError: !outcome.ok,
      };
    },
  }));
}
