import crypto from 'node:crypto';
import type { AgentStreamEvent, SequencedAgentStreamEvent } from './types';
import { parseScopeIdOrThrow } from './scope';

export type AgentRunStatus = 'running' | 'completed' | 'error' | 'aborted';

type ClientVerifyRequestEvent = Extract<
  AgentStreamEvent,
  { type: 'client_verify_request' }
>;

export interface ActiveRunEventEntry {
  seq: number;
  event: SequencedAgentStreamEvent;
  encoded?: Uint8Array;
}

interface RunSubscriber {
  onEvent: (event: SequencedAgentStreamEvent, encoded?: Uint8Array) => void;
  onEnd: () => void;
}

export interface ActiveAgentRun {
  runId: string;
  conversationId: number;
  ownerSub: string;
  siteId: string;
  userMessageId: number;
  startedAt: number;
  status: AgentRunStatus;
  abortController: AbortController;
  events: AgentStreamEvent[];
  eventEntries: ActiveRunEventEntry[];
  nextSeq: number;
  pendingVerifyRequests: Map<string, ClientVerifyRequestEvent>;
  subscribers: Set<RunSubscriber>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const FINISHED_RUN_TTL_MS = 60_000;
const sharedTextEncoder = new TextEncoder();

const globalStore = globalThis as typeof globalThis & {
  __linggoAgentRunManager?: Map<number, ActiveAgentRun>;
};

function getRunMap(): Map<number, ActiveAgentRun> {
  if (!globalStore.__linggoAgentRunManager) {
    globalStore.__linggoAgentRunManager = new Map();
  }
  return globalStore.__linggoAgentRunManager;
}

function encodeStreamEntry(entry: ActiveRunEventEntry): Uint8Array {
  if (!entry.encoded) {
    entry.encoded = sharedTextEncoder.encode(`${JSON.stringify(entry.event)}\n`);
  }
  return entry.encoded;
}

export function getActiveRun(
  conversationId: number,
  ownerSub: string,
  siteId: number | string,
  options?: { includeRecentlyFinished?: boolean }
): ActiveAgentRun | null {
  const run = getRunMap().get(conversationId);
  if (!run) return null;
  const normalizedScope = parseScopeIdOrThrow(siteId);
  if (run.ownerSub !== ownerSub || run.siteId !== normalizedScope) return null;
  if (!options?.includeRecentlyFinished && run.status !== 'running') return null;
  return run;
}

export function createActiveRun(params: {
  runId?: string;
  conversationId: number;
  ownerSub: string;
  siteId: number | string;
  userMessageId: number;
}): ActiveAgentRun {
  const map = getRunMap();
  const prev = map.get(params.conversationId);
  if (prev?.cleanupTimer) {
    clearTimeout(prev.cleanupTimer);
  }

  const run: ActiveAgentRun = {
    runId: params.runId || `run_${crypto.randomBytes(8).toString('hex')}`,
    conversationId: params.conversationId,
    ownerSub: params.ownerSub,
    siteId: parseScopeIdOrThrow(params.siteId),
    userMessageId: params.userMessageId,
    startedAt: Date.now(),
    status: 'running',
    abortController: new AbortController(),
    events: [],
    eventEntries: [],
    nextSeq: 1,
    pendingVerifyRequests: new Map(),
    subscribers: new Set(),
  };

  map.set(params.conversationId, run);
  return run;
}

export function emitRunEvent(run: ActiveAgentRun, event: AgentStreamEvent): void {
  let sequencedEvent: SequencedAgentStreamEvent;
  let preEncoded: Uint8Array | undefined;

  if (event.type === 'client_verify_request') {
    run.pendingVerifyRequests.set(event.requestId, event);
  }

  if (event.type === 'text_delta' || event.type === 'thinking_delta') {
    const seq = run.nextSeq++;
    sequencedEvent = { ...event, seq };
    preEncoded = sharedTextEncoder.encode(`${JSON.stringify(sequencedEvent)}\n`);

    const last = run.events[run.events.length - 1];
    if (last && last.type === event.type) {
      last.delta += event.delta;
    } else {
      run.events.push({ ...event });
    }
    run.eventEntries.push({ seq, event: sequencedEvent, encoded: preEncoded });
  } else {
    const seq = run.nextSeq++;
    sequencedEvent = { ...event, seq };
    run.events.push(event);
    const entry: ActiveRunEventEntry = { seq, event: sequencedEvent };
    preEncoded = encodeStreamEntry(entry);
    run.eventEntries.push(entry);
  }

  for (const sub of Array.from(run.subscribers)) {
    try {
      sub.onEvent(sequencedEvent, preEncoded);
    } catch {
      // ignore closed subscriber
    }
  }
}

export function emitCustomRunEvent(
  run: ActiveAgentRun,
  event: string,
  payload: unknown
): void {
  emitRunEvent(run, {
    type: 'custom',
    event,
    payload,
  });
}

export function clearPendingVerifyRequest(
  run: ActiveAgentRun,
  requestId: string
): void {
  run.pendingVerifyRequests.delete(requestId);
}

export function subscribeToRun(
  run: ActiveAgentRun,
  subscriber: RunSubscriber,
  options?: { afterSeq?: number }
): () => void {
  const afterSeq =
    typeof options?.afterSeq === 'number' && Number.isFinite(options.afterSeq) && options.afterSeq > 0
      ? Math.floor(options.afterSeq)
      : 0;

  const replayedVerifyIds = new Set<string>();
  for (const entry of run.eventEntries) {
    if (entry.seq <= afterSeq) continue;
    if (entry.event.type === 'client_verify_request') {
      replayedVerifyIds.add(entry.event.requestId);
    }
    try {
      subscriber.onEvent(entry.event, encodeStreamEntry(entry));
    } catch {
      return () => {};
    }
  }

  for (const verifyEvt of run.pendingVerifyRequests.values()) {
    if (replayedVerifyIds.has(verifyEvt.requestId)) continue;
    try {
      subscriber.onEvent(verifyEvt);
    } catch {
      return () => {};
    }
  }

  if (run.status !== 'running') {
    try {
      subscriber.onEnd();
    } catch {
      // ignore
    }
    return () => {};
  }

  run.subscribers.add(subscriber);
  return () => {
    run.subscribers.delete(subscriber);
  };
}

export function finishRun(run: ActiveAgentRun, status: Exclude<AgentRunStatus, 'running'>): void {
  if (run.status !== 'running') return;
  run.status = status;
  run.pendingVerifyRequests.clear();

  const subs = Array.from(run.subscribers);
  run.subscribers.clear();
  for (const sub of subs) {
    try {
      sub.onEnd();
    } catch {
      // ignore
    }
  }

  if (run.cleanupTimer) {
    clearTimeout(run.cleanupTimer);
  }
  run.cleanupTimer = setTimeout(() => {
    const map = getRunMap();
    if (map.get(run.conversationId)?.runId === run.runId) {
      map.delete(run.conversationId);
    }
  }, FINISHED_RUN_TTL_MS);
}

export function abortActiveRun(
  conversationId: number,
  ownerSub: string,
  siteId: number | string,
  expectedRunId?: string
): boolean {
  const run = getActiveRun(conversationId, ownerSub, siteId);
  if (!run) return false;
  if (expectedRunId && run.runId !== expectedRunId) return false;
  if (!run.abortController.signal.aborted) {
    run.abortController.abort();
  }
  return true;
}

export function clearActiveRun(conversationId: number): void {
  const map = getRunMap();
  const existing = map.get(conversationId);
  if (!existing) return;
  if (existing.cleanupTimer) {
    clearTimeout(existing.cleanupTimer);
  }
  existing.pendingVerifyRequests.clear();
  for (const sub of Array.from(existing.subscribers)) {
    try {
      sub.onEnd();
    } catch {
      // ignore
    }
  }
  existing.subscribers.clear();
  map.delete(conversationId);
}

export function createRunNdjsonResponse(
  run: ActiveAgentRun,
  requestSignal: AbortSignal,
  options?: { afterSeq?: number }
): Response {
  let unsubscribe = () => {};
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const closeStream = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        requestSignal.removeEventListener('abort', onClientDisconnect);
        try {
          controller.close();
        } catch {
          // ignore already closed
        }
      };

      const onClientDisconnect = () => {
        // 仅断开当前 HTTP 订阅，不中止后台正在执行的 Agent 任务
        closeStream();
      };

      if (requestSignal.aborted) {
        closeStream();
        return;
      }

      requestSignal.addEventListener('abort', onClientDisconnect, { once: true });

      unsubscribe = subscribeToRun(
        run,
        {
          onEvent(event, encoded) {
            if (closed) return;
            try {
              controller.enqueue(
                encoded ?? sharedTextEncoder.encode(`${JSON.stringify(event)}\n`)
              );
            } catch {
              closeStream();
            }
          },
          onEnd() {
            closeStream();
          },
        },
        options
      );
    },
    cancel() {
      closed = true;
      unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
