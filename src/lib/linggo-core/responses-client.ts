import { buildAgentGatewayHeaders } from './config';
import type { ResponsesFunctionToolSchema, StoredFunctionCall } from './types';

export type ResponsesInputContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string };

export type ResponsesInputItem =
  | {
      type: 'message';
      role: 'user' | 'assistant';
      content: string | ResponsesInputContentPart[];
    }
  | {
      type: 'function_call';
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: 'function_call_output';
      call_id: string;
      output: string;
    };

export interface ResponsesUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ResponsesTurnResult {
  text: string;
  reasoning?: string;
  functionCalls: StoredFunctionCall[];
  usage?: ResponsesUsage;
}

function extractUsageFromResponseObj(raw: unknown): ResponsesUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const usageObj =
    rec.usage && typeof rec.usage === 'object'
      ? (rec.usage as Record<string, unknown>)
      : null;
  if (!usageObj) return undefined;
  const rawInput =
    typeof usageObj.input_tokens === 'number'
      ? usageObj.input_tokens
      : typeof usageObj.prompt_tokens === 'number'
        ? usageObj.prompt_tokens
        : 0;
  const rawOutput =
    typeof usageObj.output_tokens === 'number'
      ? usageObj.output_tokens
      : typeof usageObj.completion_tokens === 'number'
        ? usageObj.completion_tokens
        : 0;
  const rawTotal =
    typeof usageObj.total_tokens === 'number'
      ? usageObj.total_tokens
      : rawInput + rawOutput;
  if (rawInput <= 0 && rawOutput <= 0 && rawTotal <= 0) return undefined;
  return {
    inputTokens: Math.max(0, Math.round(rawInput)),
    outputTokens: Math.max(0, Math.round(rawOutput)),
    totalTokens: Math.max(0, Math.round(rawTotal)),
  };
}

function extractTextFromOutputArray(output: unknown): string {
  if (!Array.isArray(output)) return '';
  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.type === 'message' && Array.isArray(rec.content)) {
      for (const part of rec.content) {
        if (!part || typeof part !== 'object') continue;
        const p = part as Record<string, unknown>;
        if (
          (p.type === 'output_text' || p.type === 'text') &&
          typeof p.text === 'string'
        ) {
          chunks.push(p.text);
        }
      }
    }
  }
  return chunks.join('');
}

function extractReasoningFromOutputArray(output: unknown): string {
  if (!Array.isArray(output)) return '';
  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.type === 'reasoning') {
      if (Array.isArray(rec.summary)) {
        for (const s of rec.summary) {
          if (s && typeof s === 'object' && typeof (s as Record<string, unknown>).text === 'string') {
            chunks.push((s as Record<string, unknown>).text as string);
          }
        }
      }
      if (Array.isArray(rec.content)) {
        for (const c of rec.content) {
          if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
            chunks.push((c as Record<string, unknown>).text as string);
          }
        }
      }
      if (typeof rec.text === 'string' && rec.text.trim()) {
        chunks.push(rec.text);
      }
    }
  }
  return chunks.join('\n').trim();
}

function recordFunctionCall(
  map: Map<string, StoredFunctionCall>,
  rawItem: unknown
): void {
  if (!rawItem || typeof rawItem !== 'object') return;
  const item = rawItem as Record<string, unknown>;
  if (item.type !== 'function_call') return;

  const callId =
    typeof item.call_id === 'string' && item.call_id.trim()
      ? item.call_id.trim()
      : typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : '';
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!callId || !name) return;

  const rawArgs = item.arguments;
  const argsStr =
    typeof rawArgs === 'string'
      ? rawArgs
      : rawArgs !== undefined && rawArgs !== null
        ? JSON.stringify(rawArgs)
        : '{}';

  map.set(callId, {
    call_id: callId,
    name,
    arguments: argsStr || '{}',
  });
}

export async function parseResponsesSseStream(
  stream: ReadableStream<Uint8Array>,
  options?: {
    onTextDelta?: (delta: string) => void;
    onReasoningDelta?: (delta: string) => void;
    onChunk?: () => void;
    signal?: AbortSignal;
  }
): Promise<ResponsesTurnResult> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let textBuffer = '';
  let reasoningBuffer = '';
  let sawTextDelta = false;
  let sawReasoningDelta = false;
  let capturedUsage: ResponsesUsage | undefined;
  const functionCallsByCallId = new Map<string, StoredFunctionCall>();

  const processEventBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = '';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n').trim();
    if (!rawData || rawData === '[DONE]') return;

    let parsed: Record<string, unknown>;
    try {
      const json: unknown = JSON.parse(rawData);
      if (!json || typeof json !== 'object') return;
      parsed = json as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof parsed.type === 'string' ? parsed.type : eventName;

    if (
      type === 'response.reasoning_summary_text.delta' ||
      type === 'response.reasoning_text.delta' ||
      type === 'response.reasoning.delta'
    ) {
      const delta =
        typeof parsed.delta === 'string'
          ? parsed.delta
          : typeof parsed.text === 'string'
            ? parsed.text
            : '';
      if (delta) {
        sawReasoningDelta = true;
        reasoningBuffer += delta;
        options?.onReasoningDelta?.(delta);
      }
      return;
    }

    if (
      (type === 'response.reasoning_summary_text.done' ||
        type === 'response.reasoning_text.done') &&
      !sawReasoningDelta
    ) {
      const fullReasoning = typeof parsed.text === 'string' ? parsed.text : '';
      if (fullReasoning) {
        sawReasoningDelta = true;
        reasoningBuffer += fullReasoning;
        options?.onReasoningDelta?.(fullReasoning);
      }
      return;
    }

    if (type === 'response.output_text.delta') {
      const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
      if (delta) {
        sawTextDelta = true;
        textBuffer += delta;
        options?.onTextDelta?.(delta);
      }
      return;
    }

    if (type === 'response.output_text.done' && !sawTextDelta) {
      const fullText = typeof parsed.text === 'string' ? parsed.text : '';
      if (fullText) {
        sawTextDelta = true;
        textBuffer += fullText;
        options?.onTextDelta?.(fullText);
      }
      return;
    }

    if (type === 'response.output_item.done') {
      const item = parsed.item;
      recordFunctionCall(functionCallsByCallId, item);
      if (!sawReasoningDelta && item && typeof item === 'object') {
        const fallbackReasoning = extractReasoningFromOutputArray([item]);
        if (fallbackReasoning) {
          sawReasoningDelta = true;
          reasoningBuffer += fallbackReasoning;
          options?.onReasoningDelta?.(fallbackReasoning);
        }
      }
      if (!sawTextDelta && item && typeof item === 'object') {
        const fallbackText = extractTextFromOutputArray([item]);
        if (fallbackText) {
          sawTextDelta = true;
          textBuffer += fallbackText;
          options?.onTextDelta?.(fallbackText);
        }
      }
      return;
    }

    if (type === 'response.completed' || type === 'response.incomplete') {
      const responseObj =
        parsed.response && typeof parsed.response === 'object'
          ? (parsed.response as Record<string, unknown>)
          : parsed;
      const parsedUsage = extractUsageFromResponseObj(responseObj);
      if (parsedUsage) {
        capturedUsage = parsedUsage;
      }
      const output = responseObj.output;
      if (Array.isArray(output)) {
        for (const item of output) {
          recordFunctionCall(functionCallsByCallId, item);
        }
        if (!sawReasoningDelta) {
          const fallbackReasoning = extractReasoningFromOutputArray(output);
          if (fallbackReasoning) {
            sawReasoningDelta = true;
            reasoningBuffer += fallbackReasoning;
            options?.onReasoningDelta?.(fallbackReasoning);
          }
        }
        if (!sawTextDelta) {
          const fallbackText = extractTextFromOutputArray(output);
          if (fallbackText) {
            sawTextDelta = true;
            textBuffer += fallbackText;
            options?.onTextDelta?.(fallbackText);
          }
        }
      }
      return;
    }

    if (type === 'response.failed' || type === 'error') {
      const responseObj =
        parsed.response && typeof parsed.response === 'object'
          ? (parsed.response as Record<string, unknown>)
          : parsed;
      const errObj =
        (responseObj.error && typeof responseObj.error === 'object'
          ? (responseObj.error as Record<string, unknown>)
          : null) ||
        (parsed.error && typeof parsed.error === 'object'
          ? (parsed.error as Record<string, unknown>)
          : null);
      const errMsg =
        (errObj && typeof errObj.message === 'string' && errObj.message) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        '模型服务返回错误';
      throw new Error(errMsg);
    }
  };

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  options?.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (options?.signal?.aborted) {
        throw new DOMException('请求已中止', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (done) break;
      options?.onChunk?.();
      buffer += decoder.decode(value, { stream: true });

      let match: RegExpExecArray | null;
      const separator = /\r?\n\r?\n/;
      while ((match = separator.exec(buffer)) !== null) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        if (block.trim()) {
          processEventBlock(block);
        }
      }
    }

    const tail = buffer + decoder.decode();
    if (tail.trim()) {
      processEventBlock(tail);
    }
  } finally {
    options?.signal?.removeEventListener('abort', onAbort);
  }

  return {
    text: textBuffer,
    ...(reasoningBuffer ? { reasoning: reasoningBuffer } : {}),
    functionCalls: Array.from(functionCallsByCallId.values()),
    ...(capturedUsage ? { usage: capturedUsage } : {}),
  };
}

const RETRYABLE_GATEWAY_STATUSES = new Set([502, 503, 504]);
const MAX_GATEWAY_RETRIES = 2;

function formatGatewayErrorMessage(
  status: number,
  statusText: string,
  errText: string
): string {
  const trimmed = errText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string };
        message?: string;
      };
      const jsonMsg = parsed.error?.message || parsed.message;
      if (jsonMsg && typeof jsonMsg === 'string') {
        return `AI 网关请求失败（HTTP ${status}）：${jsonMsg.slice(0, 300)}`;
      }
    } catch {
      // not JSON
    }
  }

  const looksLikeHtml =
    /^\s*</i.test(trimmed) || /<html|<body|<title|<center/i.test(trimmed);

  if (status === 502) {
    return 'AI 服务网关临时波动（502），已自动重试仍未恢复，请稍等几秒再试';
  }
  if (status === 503) {
    return 'AI 服务暂时繁忙（503），已自动重试仍未恢复，请稍等几秒再试';
  }
  if (status === 504) {
    return 'AI 服务网关响应超时（504），建议稍后重试或新开一段对话';
  }
  if (status === 429) {
    return 'AI 请求频率触发限流（429），请稍等几秒再试';
  }
  if (looksLikeHtml || !trimmed) {
    if (status >= 500) {
      return `AI 服务网关暂时异常（HTTP ${status}），请稍后重试`;
    }
    return `AI 网关请求失败（HTTP ${status}）：${statusText || '请稍后重试'}`;
  }

  return `AI 网关请求失败（HTTP ${status}）：${trimmed.slice(0, 240)}`;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('请求已中止', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('请求已中止', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function callResponsesApiStream(params: {
  responsesUrl: string;
  apiKey: string;
  model: string;
  instructions: string;
  input: ResponsesInputItem[];
  tools: ResponsesFunctionToolSchema[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
}): Promise<ResponsesTurnResult> {
  const timeoutMs = params.timeoutMs ?? 180_000;
  const timeoutSec = Math.max(1, Math.round(timeoutMs / 1000));
  const payload = JSON.stringify({
    model: params.model,
    instructions: params.instructions,
    input: params.input,
    tools: params.tools,
    stream: true,
    store: false,
  });

  for (let attempt = 0; attempt <= MAX_GATEWAY_RETRIES; attempt += 1) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        controller.abort(new Error(`AI 接口响应超时（${timeoutSec} 秒无响应）`));
      }, timeoutMs);
    };
    resetIdleTimer();

    const forwardAbort = () => {
      controller.abort(
        params.signal?.reason ?? new DOMException('请求已中止', 'AbortError')
      );
    };
    if (params.signal) {
      if (params.signal.aborted) {
        if (timer) clearTimeout(timer);
        throw new DOMException('请求已中止', 'AbortError');
      }
      params.signal.addEventListener('abort', forwardAbort, { once: true });
    }

    let shouldRetry = false;
    try {
      const res = await fetch(params.responsesUrl, {
        method: 'POST',
        headers: buildAgentGatewayHeaders(params.apiKey, {
          Accept: 'text/event-stream',
        }),
        body: payload,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (
          RETRYABLE_GATEWAY_STATUSES.has(res.status) &&
          attempt < MAX_GATEWAY_RETRIES
        ) {
          shouldRetry = true;
        } else {
          throw new Error(
            formatGatewayErrorMessage(res.status, res.statusText, errText)
          );
        }
      } else {
        resetIdleTimer();
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const json = (await res.json()) as Record<string, unknown>;
          const functionCallsByCallId = new Map<string, StoredFunctionCall>();
          const output = json.output;
          if (Array.isArray(output)) {
            for (const item of output) {
              recordFunctionCall(functionCallsByCallId, item);
            }
          }
          const reasoning = extractReasoningFromOutputArray(output);
          if (reasoning) {
            params.onReasoningDelta?.(reasoning);
          }
          const text =
            (typeof json.output_text === 'string' && json.output_text) ||
            extractTextFromOutputArray(output);
          if (text) {
            params.onTextDelta?.(text);
          }
          const parsedUsage = extractUsageFromResponseObj(json);
          return {
            text,
            ...(reasoning ? { reasoning } : {}),
            functionCalls: Array.from(functionCallsByCallId.values()),
            ...(parsedUsage ? { usage: parsedUsage } : {}),
          };
        }

        if (!res.body) {
          throw new Error('AI 网关返回空响应体');
        }

        return await parseResponsesSseStream(res.body, {
          onTextDelta: params.onTextDelta,
          onReasoningDelta: params.onReasoningDelta,
          onChunk: resetIdleTimer,
          signal: controller.signal,
        });
      }
    } finally {
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener('abort', forwardAbort);
    }

    if (shouldRetry) {
      await sleepWithAbort(800 * (attempt + 1), params.signal);
    }
  }

  throw new Error('AI 服务网关临时波动，请稍后重试');
}
