'use client';

import React, { useEffect, useRef, useState } from 'react';
import { LgBadge as Badge, LgCollapse as Collapse } from './LingGoPrimitives';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
  Wrench,
} from 'lucide-react';
import LingGoDotPerimeterOverlay from './LingGoDotPerimeterOverlay';
import LingGoMark from './LingGoMark';
import type {
  AgentMessageView,
  AgentPendingActionView,
  AgentToolEvent,
  LingGoThemeKey,
} from './types';

export interface LingGoThemeTokens {
  label: string;
  mantineColor: 'blue' | 'teal' | 'yellow';
  iconClass: string;
  railClass: string;
  userBubbleClass: string;
  wakeTabClass: string;
  headerBadgeClass: string;
  selectionPillClass: string;
}

export const LINGGO_THEMES: Record<LingGoThemeKey, LingGoThemeTokens> = {
  mtai: {
    label: '极简黑白（默认）',
    mantineColor: 'blue',
    iconClass: 'text-neutral-900 dark:text-[#f5f5f3]',
    railClass: 'border-neutral-200 dark:border-[#2e2e2b]',
    userBubbleClass:
      'relative max-w-[88%] rounded-2xl border border-neutral-200/90 bg-neutral-100/90 px-3.5 py-2.5 text-neutral-900 dark:border-[#2e2e2b] dark:bg-[#232321] dark:text-neutral-100',
    wakeTabClass:
      'fixed right-0 top-1/2 z-40 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-1.5 rounded-l-xl border border-r-0 border-neutral-300 bg-white px-2.5 py-3.5 text-neutral-900 shadow-[0_8px_24px_rgba(0,0,0,0.12)] transition-all hover:bg-neutral-50 hover:pr-3.5 dark:border-[#2e2e2b] dark:bg-[#1a1a19] dark:text-[#f5f5f3] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] dark:hover:bg-[#232321]',
    headerBadgeClass:
      'flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-100 text-neutral-900 dark:border-[#2e2e2b] dark:bg-[#141413] dark:text-[#f5f5f3]',
    selectionPillClass:
      'mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-neutral-200/90 bg-neutral-100/80 px-2.5 py-1 text-[11px] text-neutral-800 dark:border-[#2e2e2b] dark:bg-[#232321] dark:text-neutral-200',
  },
  blue: {
    label: '极简蓝',
    mantineColor: 'blue',
    iconClass: 'text-blue-600/85 dark:text-blue-400/90',
    railClass: 'border-neutral-200 dark:border-[#2e3440]',
    userBubbleClass:
      'relative max-w-[88%] rounded-2xl border border-blue-200/90 bg-blue-50/90 px-3.5 py-2.5 text-neutral-900 dark:border-[#253654] dark:bg-[#162033] dark:text-neutral-100',
    wakeTabClass:
      'fixed right-0 top-1/2 z-40 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-1.5 rounded-l-xl border border-r-0 border-blue-300 bg-white px-2.5 py-3.5 text-blue-600 shadow-[0_8px_24px_rgba(0,0,0,0.12)] transition-all hover:bg-blue-50 hover:pr-3.5 dark:border-[#2b3f66] dark:bg-[#141a26] dark:text-blue-400 dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] dark:hover:bg-[#1a2436]',
    headerBadgeClass:
      'flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50/70 text-blue-600 dark:border-[#253654] dark:bg-[#141d2e] dark:text-blue-400',
    selectionPillClass:
      'mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-blue-200/80 bg-blue-50/70 px-2.5 py-1 text-[11px] text-blue-900 dark:border-[#253654] dark:bg-[#162033] dark:text-blue-200',
  },
  teal: {
    label: '墨玉绿（护眼）',
    mantineColor: 'teal',
    iconClass: 'text-teal-600/85 dark:text-teal-400/90',
    railClass: 'border-neutral-200 dark:border-[#2b3636]',
    userBubbleClass:
      'relative max-w-[88%] rounded-2xl border border-teal-200/90 bg-teal-50/85 px-3.5 py-2.5 text-neutral-900 dark:border-[#1f3d3b] dark:bg-[#122626] dark:text-neutral-100',
    wakeTabClass:
      'fixed right-0 top-1/2 z-40 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-1.5 rounded-l-xl border border-r-0 border-teal-300 bg-white px-2.5 py-3.5 text-teal-700 shadow-[0_8px_24px_rgba(0,0,0,0.12)] transition-all hover:bg-teal-50 hover:pr-3.5 dark:border-[#224745] dark:bg-[#122021] dark:text-teal-400 dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] dark:hover:bg-[#182d2e]',
    headerBadgeClass:
      'flex h-8 w-8 items-center justify-center rounded-lg border border-teal-200/80 bg-teal-50/70 text-teal-700 dark:border-[#1f3d3b] dark:bg-[#112222] dark:text-teal-400',
    selectionPillClass:
      'mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-teal-200/80 bg-teal-50/70 px-2.5 py-1 text-[11px] text-teal-900 dark:border-[#1f3d3b] dark:bg-[#122626] dark:text-teal-200',
  },
  gold: {
    label: '官网鎏金（品牌）',
    mantineColor: 'yellow',
    iconClass: 'text-amber-600/85 dark:text-[#ffd31a]/85',
    railClass: 'border-[#e3dccb] dark:border-[#323642]',
    userBubbleClass:
      'relative max-w-[88%] rounded-2xl border border-[#e6cf7a] bg-[#fff4c2] px-3.5 py-2.5 text-[#1f1b10] dark:border-[#6e581c] dark:bg-[#332a12] dark:text-[#f8f3e3]',
    wakeTabClass:
      'fixed right-0 top-1/2 z-40 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-1.5 rounded-l-xl border border-r-0 border-[#e6cf7a] bg-[#fff4c2] px-2.5 py-3.5 text-[#7a5600] shadow-[0_8px_24px_rgba(0,0,0,0.14)] transition-all hover:bg-[#ffec99] hover:pr-3.5 dark:border-[#6e581c] dark:bg-[#2b2311] dark:text-[#ffd31a] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] dark:hover:bg-[#3a2f15]',
    headerBadgeClass:
      'flex h-8 w-8 items-center justify-center rounded-lg border border-[#e6cf7a]/80 bg-[#fff8dc] text-[#7a5600] dark:border-[#5c4918] dark:bg-[#261f0e] dark:text-[#ffd31a]',
    selectionPillClass:
      'mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-amber-300/60 bg-amber-50/70 px-2.5 py-1 text-[11px] text-amber-900 dark:border-[#6e581c] dark:bg-[#2a2112] dark:text-[#f6d978]',
  },
};

export type TimelineEntry =
  | { kind: 'thinking'; id: string; content: string }
  | { kind: 'tools'; id: string; events: AgentToolEvent[] };

type ResolvedToolDisplayStatus =
  | AgentToolEvent['status']
  | 'cancelled'
  | 'expired';

interface ResolvedToolEventDisplay extends Omit<AgentToolEvent, 'status'> {
  status: ResolvedToolDisplayStatus;
}

function resolveToolEventsWithPending(
  events: AgentToolEvent[],
  pendingActions?: AgentPendingActionView[]
): ResolvedToolEventDisplay[] {
  if (!pendingActions || pendingActions.length === 0) {
    return events;
  }
  const byCallId = new Map(pendingActions.map((pa) => [pa.callId, pa]));
  return events.map((ev) => {
    const matched = byCallId.get(ev.callId);
    if (!matched) return ev;

    switch (matched.status) {
      case 'pending':
        return { ...ev, status: 'pending_confirmation' };
      case 'executing':
        return { ...ev, status: 'running', summary: '正在执行高危操作...' };
      case 'confirmed':
        return {
          ...ev,
          status: 'completed',
          ok: true,
          writtenToDraft: matched.writtenToDraft ?? true,
          summary: matched.resultSummary || ev.summary,
          errorMessage: undefined,
        };
      case 'cancelled':
        return {
          ...ev,
          status: 'cancelled',
          ok: false,
          writtenToDraft: false,
          summary: matched.resultSummary || '已取消',
          errorMessage: undefined,
        };
      case 'expired':
        return {
          ...ev,
          status: 'expired',
          ok: false,
          writtenToDraft: false,
          summary: matched.resultSummary || '已超过 30 分钟有效期并失效',
          errorMessage: undefined,
        };
      case 'failed':
        return {
          ...ev,
          status: 'error',
          ok: false,
          writtenToDraft: false,
          summary: matched.resultSummary || '执行失败',
          errorMessage: matched.errorMessage || ev.errorMessage,
        };
      case 'interrupted':
        return {
          ...ev,
          status: 'error',
          ok: false,
          writtenToDraft: false,
          summary: matched.resultSummary || '执行中断（状态待核对）',
          errorMessage: matched.errorMessage || '执行结果尚未确认，请先核对业务状态',
        };
    }
  });
}

export function AgentThinkingIndicator({
  model,
  elapsedSec,
  timeline,
  accentClass = 'text-blue-600 dark:text-blue-400',
}: {
  model?: string | null;
  elapsedSec: number;
  timeline: TimelineEntry[];
  accentClass?: string;
}) {
  let statusLabel = '正在思考';
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const entry = timeline[i];
    if (entry.kind === 'tools') {
      const running = [...entry.events].reverse().find((ev) => ev.status === 'running');
      if (running) {
        statusLabel = `正在调用 ${running.title || running.toolName}`;
        break;
      }
    }
  }
  if (statusLabel === '正在思考' && timeline.length > 0) {
    const latest = timeline[timeline.length - 1];
    if (latest.kind === 'thinking') {
      statusLabel = '正在深度思考';
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[10px] bg-white px-3 py-1.5 text-xs dark:bg-[#161615]"
    >
      <LingGoDotPerimeterOverlay radius={10} active />
      <span className="inline-flex min-w-0 items-center gap-2">
        <LingGoMark className={`bbg-linggo-breathe h-4 w-4 shrink-0 ${accentClass}`} />
        <span className="truncate font-medium tracking-tight text-neutral-900 dark:text-[#ececea]">
          {statusLabel}
        </span>
        <span aria-hidden="true" className="bbg-tj-led is-on is-blink" />
      </span>
      {(model || elapsedSec > 0) && (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-neutral-500 dark:text-[#9b9b98]">
          {model && <span>{model}</span>}
          {model && elapsedSec > 0 && (
            <span aria-hidden="true" className="opacity-45">
              /
            </span>
          )}
          {elapsedSec > 0 && (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span
                aria-hidden="true"
                className="bbg-dot-led text-emerald-500 dark:text-emerald-400"
              />
              {elapsedSec}s
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export function ThinkingBlock({
  content,
  isStreaming = false,
  defaultOpened = false,
  stepLabel,
  theme = LINGGO_THEMES.blue,
}: {
  content?: string;
  isStreaming?: boolean;
  defaultOpened?: boolean;
  stepLabel?: string;
  theme?: LingGoThemeTokens;
}) {
  const [opened, setOpened] = useState(defaultOpened);
  const userToggledRef = useRef(false);
  const prevStreamingRef = useRef(isStreaming);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const autoStickRef = useRef(true);
  const trimmed = (content || '').trim();

  useEffect(() => {
    if (prevStreamingRef.current && !isStreaming && !userToggledRef.current) {
      setOpened(false);
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    if (!isStreaming || !opened || !autoStickRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [trimmed, isStreaming, opened]);

  if (!trimmed) return null;

  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => {
          userToggledRef.current = true;
          setOpened((prev) => !prev);
        }}
        className="inline-flex cursor-pointer items-center gap-1.5 py-0.5 text-left text-neutral-500 transition-colors hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
      >
        {isStreaming ? (
          <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${theme.iconClass}`} />
        ) : (
          <Brain className={`h-3.5 w-3.5 shrink-0 ${theme.iconClass}`} />
        )}
        <span className="font-medium">
          {stepLabel || (isStreaming ? '思考中' : '思考过程')}
        </span>
        <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
          {trimmed.length} 字
        </span>
        {opened ? (
          <ChevronUp className="h-3 w-3 opacity-70" />
        ) : (
          <ChevronDown className="h-3 w-3 opacity-70" />
        )}
      </button>
      <Collapse expanded={opened}>
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            autoStickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
          }}
          className={`bbg-thin-scroll ml-1.5 mt-1 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words border-l pl-3 pr-2 text-[11.5px] leading-relaxed text-neutral-500 dark:text-neutral-400 ${
            isStreaming ? 'max-h-44' : 'max-h-60'
          } ${theme.railClass}`}
        >
          {trimmed}
        </div>
      </Collapse>
    </div>
  );
}

export function ToolEventsBlock({
  events,
  pendingActions,
  defaultOpened = false,
  theme = LINGGO_THEMES.blue,
}: {
  events: AgentToolEvent[];
  pendingActions?: AgentPendingActionView[];
  defaultOpened?: boolean;
  theme?: LingGoThemeTokens;
}) {
  const [opened, setOpened] = useState(defaultOpened);
  if (!events || events.length === 0) return null;

  const resolvedEvents = resolveToolEventsWithPending(events, pendingActions);
  const hasWrite = resolvedEvents.some((e) => e.writtenToDraft);
  const hasError = resolvedEvents.some((e) => e.status === 'error');
  const hasRunning = resolvedEvents.some((e) => e.status === 'running');

  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => setOpened((prev) => !prev)}
        className="inline-flex cursor-pointer items-center gap-1.5 py-0.5 text-left text-neutral-500 transition-colors hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
      >
        {hasRunning ? (
          <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${theme.iconClass}`} />
        ) : (
          <Wrench className={`h-3.5 w-3.5 shrink-0 ${theme.iconClass}`} />
        )}
        <span className="font-medium">调用了 {resolvedEvents.length} 个工具</span>
        {!opened && hasRunning && (
          <Badge
            size="xs"
            color={theme.mantineColor}
            variant="light"
            leftSection={<Loader2 className="h-2.5 w-2.5 animate-spin" />}
          >
            执行中
          </Badge>
        )}
        {hasWrite && (
          <Badge size="xs" color="teal" variant="light">
            已写草稿
          </Badge>
        )}
        {hasError && (
          <Badge size="xs" color="red" variant="light">
            含错误
          </Badge>
        )}
        {opened ? <ChevronUp className="h-3 w-3 opacity-70" /> : <ChevronDown className="h-3 w-3 opacity-70" />}
      </button>

      <Collapse expanded={opened}>
        <div className={`ml-1.5 mt-1 space-y-1.5 border-l pl-3 ${theme.railClass}`}>
          {resolvedEvents.map((ev) => (
            <div key={ev.callId} className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
                  {ev.toolName}
                </span>
                <Badge
                  size="xs"
                  variant="light"
                  leftSection={
                    ev.status === 'running' ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : undefined
                  }
                  color={
                    ev.status === 'completed'
                      ? ev.writtenToDraft
                        ? 'teal'
                        : 'blue'
                      : ev.status === 'pending_confirmation'
                        ? 'orange'
                        : ev.status === 'running'
                          ? theme.mantineColor
                          : ev.status === 'cancelled'
                            ? 'gray'
                            : 'red'
                  }
                >
                  {ev.status === 'completed'
                    ? ev.writtenToDraft
                      ? '已写草稿'
                      : '已读取'
                    : ev.status === 'pending_confirmation'
                      ? '待确认'
                      : ev.status === 'running'
                        ? '执行中'
                        : ev.status === 'cancelled'
                          ? '已取消'
                          : ev.status === 'expired'
                            ? '已过期'
                            : '失败'}
                </Badge>
                {ev.truncated && (
                  <Badge size="xs" color="orange" variant="outline">
                    结果已截断
                  </Badge>
                )}
              </div>
              {ev.summary && (
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {ev.summary}
                </div>
              )}
              {ev.errorMessage && ev.errorMessage !== ev.summary && (
                <div className="text-[11px] text-red-600 dark:text-red-400">
                  {ev.errorMessage}
                </div>
              )}
            </div>
          ))}
        </div>
      </Collapse>
    </div>
  );
}

export function InterleavedTimelineBlock({
  entries,
  pendingActions,
  isStreaming = false,
  theme = LINGGO_THEMES.blue,
}: {
  entries: TimelineEntry[];
  pendingActions?: AgentPendingActionView[];
  isStreaming?: boolean;
  theme?: LingGoThemeTokens;
}) {
  const [outerOpened, setOuterOpened] = useState(isStreaming);
  if (!entries || entries.length === 0) return null;

  const thinkingCount = entries.filter((e) => e.kind === 'thinking').length;
  const totalTools = entries.reduce(
    (sum, e) => sum + (e.kind === 'tools' ? e.events.length : 0),
    0
  );
  const hasWrite = entries.some(
    (e) => e.kind === 'tools' && e.events.some((ev) => ev.writtenToDraft)
  );
  const hasError = entries.some(
    (e) => e.kind === 'tools' && e.events.some((ev) => ev.status === 'error')
  );

  const renderItems = () => {
    let thinkSeq = 0;
    return entries.map((entry, idx) => {
      const isLatest = idx === entries.length - 1;
      if (entry.kind === 'thinking') {
        thinkSeq += 1;
        return (
          <ThinkingBlock
            key={entry.id}
            content={entry.content}
            isStreaming={isStreaming && isLatest}
            defaultOpened={isStreaming && isLatest}
            stepLabel={isStreaming && isLatest ? `第 ${thinkSeq} 轮思考（实时）` : `第 ${thinkSeq} 轮思考`}
            theme={theme}
          />
        );
      }
      return (
        <ToolEventsBlock
          key={entry.id}
          events={entry.events}
          pendingActions={pendingActions}
          defaultOpened={true}
          theme={theme}
        />
      );
    });
  };

  if (isStreaming) {
    return <div className="mt-2 space-y-2">{renderItems()}</div>;
  }

  return (
    <div className="mb-2 text-xs">
      <button
        type="button"
        onClick={() => setOuterOpened((prev) => !prev)}
        className="inline-flex cursor-pointer items-center gap-1.5 py-0.5 text-left text-neutral-500 transition-colors hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
      >
        <Sparkles className={`h-3.5 w-3.5 shrink-0 ${theme.iconClass}`} />
        <span className="font-medium">思考与执行过程</span>
        <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
          {thinkingCount > 0
            ? `${thinkingCount} 轮思考${totalTools > 0 ? ` · ${totalTools} 次工具` : ''}`
            : `${totalTools} 次工具`}
        </span>
        {hasWrite && (
          <Badge size="xs" color="teal" variant="light">
            已写草稿
          </Badge>
        )}
        {hasError && (
          <Badge size="xs" color="red" variant="light">
            含错误
          </Badge>
        )}
        {outerOpened ? (
          <ChevronUp className="h-3 w-3 opacity-70" />
        ) : (
          <ChevronDown className="h-3 w-3 opacity-70" />
        )}
      </button>
      <Collapse expanded={outerOpened}>
        <div className={`ml-1.5 mt-1.5 space-y-2.5 border-l pl-3 ${theme.railClass}`}>
          {renderItems()}
        </div>
      </Collapse>
    </div>
  );
}

export type DisplayMessageItem =
  | { kind: 'message'; msg: AgentMessageView; originalIndex: number }
  | { kind: 'process_group'; id: string; steps: AgentMessageView[] };

export function buildDisplayMessageGroups(
  messages: AgentMessageView[],
  isStreaming: boolean
): DisplayMessageItem[] {
  const result: DisplayMessageItem[] = [];
  let i = 0;

  const isCollapsibleStep = (idx: number): boolean => {
    const m = messages[idx];
    if (!m || m.role !== 'assistant') return false;
    const pendingActions = Array.isArray(m.pendingActions) ? m.pendingActions : [];
    const attachments = Array.isArray(m.attachments) ? m.attachments : [];
    const toolEvents = Array.isArray(m.toolEvents) ? m.toolEvents : [];
    if (pendingActions.length > 0 || attachments.length > 0) return false;
    const hasNoVisibleReply = !(m.content ?? '').trim();
    if (toolEvents.length === 0 && !hasNoVisibleReply) return false;
    const next = messages[idx + 1];
    const followedByAssistant = Boolean(next && next.role === 'assistant');
    return followedByAssistant || isStreaming || hasNoVisibleReply;
  };

  while (i < messages.length) {
    if (isCollapsibleStep(i)) {
      const steps: AgentMessageView[] = [];
      while (i < messages.length && isCollapsibleStep(i)) {
        steps.push(messages[i]);
        i += 1;
      }
      result.push({
        kind: 'process_group',
        id: `proc_${steps[0].id}_${steps[steps.length - 1].id}`,
        steps,
      });
      continue;
    }
    result.push({ kind: 'message', msg: messages[i], originalIndex: i });
    i += 1;
  }
  return result;
}

export function CollapsedProcessGroup({
  steps,
  theme = LINGGO_THEMES.blue,
}: {
  steps: AgentMessageView[];
  theme?: LingGoThemeTokens;
}) {
  const entries: TimelineEntry[] = [];
  const mergedPending: AgentPendingActionView[] = [];

  for (const step of steps) {
    const stepPending = Array.isArray(step.pendingActions) ? step.pendingActions : [];
    const stepTools = Array.isArray(step.toolEvents) ? step.toolEvents : [];
    if (stepPending.length > 0) {
      mergedPending.push(...stepPending);
    }
    const thought = (step.thinking || step.content || '').trim();
    if (thought) {
      entries.push({
        kind: 'thinking',
        id: `hist_think_${step.id}`,
        content: thought,
      });
    }
    if (stepTools.length > 0) {
      const lastEntry = entries[entries.length - 1];
      if (lastEntry && lastEntry.kind === 'tools') {
        lastEntry.events = [...lastEntry.events, ...stepTools];
      } else {
        entries.push({
          kind: 'tools',
          id: `hist_tools_${step.id}`,
          events: [...stepTools],
        });
      }
    }
  }

  if (entries.length === 0) return null;

  return (
    <div className="w-full">
      <InterleavedTimelineBlock
        entries={entries}
        pendingActions={mergedPending}
        isStreaming={false}
        theme={theme}
      />
    </div>
  );
}
