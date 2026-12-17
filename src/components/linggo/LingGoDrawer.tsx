'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Film,
  MessageSquarePlus,
  PanelLeft,
  PanelLeftClose,
  Plus,
  Quote,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import LingGoDotPerimeterOverlay from './LingGoDotPerimeterOverlay';
import LingGoInlineQuoteInput, {
  type LingGoInlineQuoteInputHandle,
} from './LingGoInlineQuoteInput';
import { extractTruncatedNotice } from '../../lib/linggo-core/truncation';
import LingGoMark from './LingGoMark';
import LingGoMarkdown from './LingGoMarkdown';
import LingGoPendingActionCard from './LingGoPendingActionCard';
import { extractQuickActions } from './quick-actions';
import LingGoSettingsModal from './LingGoSettingsModal';
import {
  AgentThinkingIndicator,
  CollapsedProcessGroup,
  InterleavedTimelineBlock,
  LINGGO_THEMES,
  ToolEventsBlock,
  buildDisplayMessageGroups,
  type TimelineEntry,
} from './LingGoTimelineBlocks';
import type {
  AgentAttachment,
  AgentConfigStatus,
  AgentConversationSummary,
  AgentMessageView,
  AgentPendingActionView,
  AgentRunStats,
  AgentStreamEvent,
  AgentToolEvent,
  LingGoClientVerifyRequest,
  LingGoDrawerHandle,
  LingGoFontSizeKey,
  LingGoPendingActionDescription,
  LingGoSettingsTab,
  LingGoThemeKey,
  LingGoUploadRuleResult,
  LingGoWelcomeCardConfig,
} from './types';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
]);
const ALLOWED_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_DOC_BYTES = 10 * 1024 * 1024;
const BASE_FILE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,video/mp4,video/webm,video/quicktime,.xlsx,.xls,.docx,.doc,.pdf,.csv,.tsv,.md,.markdown,.txt,.json';

function isDocumentAttachment(att: AgentAttachment): boolean {
  return att.kind === 'document' || !att.url;
}

function isVideoAttachment(att: AgentAttachment): boolean {
  return att.kind === 'video' || att.contentType.startsWith('video/');
}

function isSpreadsheetFilename(filename: string): boolean {
  return /\.(xlsx|xls|csv|tsv)$/i.test(filename);
}

function defaultStripUserContent(content: string): string {
  return content;
}

function parseUserQuoteBlocks(
  content: string
): Array<{ type: 'quote' | 'text'; content: string }> {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: Array<{ type: 'quote' | 'text'; content: string }> = [];
  let i = 0;

  while (i < lines.length) {
    if (/^> ?/.test(lines[i])) {
      const qLines: string[] = [];
      while (i < lines.length && /^> ?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^> ?/, ''));
        i += 1;
      }
      const qText = qLines.join('\n').trim();
      if (qText) blocks.push({ type: 'quote', content: qText });
    } else {
      const tLines: string[] = [];
      while (i < lines.length && !/^> ?/.test(lines[i])) {
        tLines.push(lines[i]);
        i += 1;
      }
      const tText = tLines.join('\n').trim();
      if (tText) blocks.push({ type: 'text', content: tText });
    }
  }

  if (blocks.length === 0) {
    return [{ type: 'text', content }];
  }
  return blocks;
}

function formatRunDuration(durationMs: number): string {
  const sec = durationMs / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(0).padStart(2, '0');
  return `${mins}m${rem}s`;
}

function formatTokenCount(tokens: number): string {
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return String(tokens);
}


const AGENT_THEME_STORAGE_KEY = 'bbg_admin_agent_theme_v2';
const AGENT_FONT_SIZE_STORAGE_KEY = 'bbg_admin_agent_font_size_v1';
const AGENT_DRAWER_WIDTH_STORAGE_KEY = 'bbg_admin_agent_drawer_width_v1';
const AGENT_SIDEBAR_OPEN_STORAGE_KEY = 'bbg_admin_agent_sidebar_open_v1';
const AGENT_DRAWER_OPEN_SESSION_KEY = 'bbg_admin_agent_drawer_opened_v1';
const DEFAULT_DRAWER_MIN_WIDTH = 760;
const DRAG_DRAWER_MIN_WIDTH = 420;

function clampDrawerWidth(width: number): number {
  if (typeof window === 'undefined') return Math.max(DRAG_DRAWER_MIN_WIDTH, Math.round(width));
  const maxW = Math.max(DRAG_DRAWER_MIN_WIDTH, Math.min(1280, Math.floor(window.innerWidth * 0.88)));
  return Math.max(DRAG_DRAWER_MIN_WIDTH, Math.min(maxW, Math.round(width)));
}

function getDefaultDrawerWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_DRAWER_MIN_WIDTH;
  return clampDrawerWidth(Math.max(DEFAULT_DRAWER_MIN_WIDTH, Math.round(window.innerWidth * 0.42)));
}

function DefaultChatSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="正在加载对话"
      className="space-y-5 py-2"
    >
      <div className="flex justify-end">
        <div className="h-9 w-44 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-white/10" />
      </div>
      <div className="space-y-2.5">
        <div className="h-4 w-48 animate-pulse rounded-md bg-neutral-200/70 dark:bg-white/10" />
        <div className="h-3.5 w-[92%] animate-pulse rounded-md bg-neutral-200/70 dark:bg-white/10" />
        <div className="h-3.5 w-[80%] animate-pulse rounded-md bg-neutral-200/70 dark:bg-white/10" />
        <div className="h-3.5 w-[64%] animate-pulse rounded-md bg-neutral-200/70 dark:bg-white/10" />
      </div>
    </div>
  );
}

function DefaultConvListSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="正在加载历史对话"
      className="space-y-1.5 py-1"
    >
      <div className="h-7 w-full animate-pulse rounded-lg bg-neutral-200/70 dark:bg-white/10" />
      <div className="h-7 w-[88%] animate-pulse rounded-lg bg-neutral-200/70 dark:bg-white/10" />
      <div className="h-7 w-[94%] animate-pulse rounded-lg bg-neutral-200/70 dark:bg-white/10" />
      <div className="h-7 w-[76%] animate-pulse rounded-lg bg-neutral-200/70 dark:bg-white/10" />
    </div>
  );
}

const DEFAULT_WELCOME_CARD: LingGoWelcomeCardConfig = {
  codeLabel: 'NO.01 // AGENT',
  studioLabel: 'LINGGO STUDIO',
  title: '智能协作与工作流助手',
  items: [
    ['对话', '多轮上下文记忆与流式深度推理'],
    ['文件', '支持图片、视频及表格/文档解析'],
    ['工具', '自动调用工作区工具与多步执行'],
    ['保护', '敏感删改经高危弹窗确认后再执行'],
  ],
  quickPrompts: ['查看当前工作区概览', '分析我上传的文档或截图'],
};

export interface LingGoDrawerProps {
  apiBasePath?: string;
  uploadUrl?: string;
  errorLogUrl?: string;
  scopeId?: number;
  scopeName?: string;
  showScopeFilter?: boolean;
  brandTitle?: string;
  wakeLabel?: string;
  headerSubtitle?: string;
  lastPath?: string;
  hidden?: boolean;
  openEventName?: string;
  welcomeCard?: LingGoWelcomeCardConfig;
  pageContext?: Record<string, unknown>;
  selectionPill?: { label: string; onClear: () => void } | null;
  bannerArea?: React.ReactNode;
  toolbarLeftExtra?: React.ReactNode;
  extraPortals?: React.ReactNode;
  extraFileAccept?: string;
  inputPlaceholder?: string;
  validateUploadFile?: (file: File) => LingGoUploadRuleResult | null;
  describePendingAction?: (action: AgentPendingActionView) => LingGoPendingActionDescription | null;
  renderPendingActionPreview?: (action: AgentPendingActionView) => React.ReactNode;
  onClientVerifyRequest?: (req: LingGoClientVerifyRequest) => Promise<unknown>;
  onDoneSideEffect?: (evt: Extract<AgentStreamEvent, { type: 'done' }>) => void;
  onConfirmSideEffect?: (json: {
    ok?: boolean;
    writtenToDraft?: boolean;
    [key: string]: unknown;
  }) => void;
  onThemeChange?: (key: LingGoThemeKey) => void;
  onOpenedChange?: (opened: boolean) => void;
  onStateChange?: (state: { isConfigured: boolean; isStreaming: boolean }) => void;
  renderMediaPreview?: (
    media: { url: string; filename: string; isVideo?: boolean } | null,
    onClose: () => void
  ) => React.ReactNode;
  renderChatSkeleton?: () => React.ReactNode;
  renderConvListSkeleton?: () => React.ReactNode;
  useLoadingState?: (rawLoading: boolean) => boolean;
  stripUserContent?: (content: string) => string;
}

function usePassthroughLoadingState(rawLoading: boolean): boolean {
  return rawLoading;
}

const LingGoDrawer = forwardRef<LingGoDrawerHandle, LingGoDrawerProps>(function LingGoDrawer(
  {
    apiBasePath = '/api/linggo',
    uploadUrl = '/api/upload',
    errorLogUrl,
    scopeId = 1,
    scopeName = '',
    showScopeFilter = true,
    brandTitle = 'LingGo',
    wakeLabel = '灵构',
    headerSubtitle,
    lastPath = '/',
    hidden = false,
    openEventName,
    welcomeCard = DEFAULT_WELCOME_CARD,
    pageContext,
    selectionPill,
    bannerArea,
    toolbarLeftExtra,
    extraPortals,
    extraFileAccept,
    inputPlaceholder,
    validateUploadFile,
    describePendingAction,
    renderPendingActionPreview,
    onClientVerifyRequest,
    onDoneSideEffect,
    onConfirmSideEffect,
    onThemeChange,
    onOpenedChange,
    onStateChange,
    renderMediaPreview,
    renderChatSkeleton,
    renderConvListSkeleton,
    useLoadingState = usePassthroughLoadingState,
    stripUserContent = defaultStripUserContent,
  },
  ref
) {
  const baseApi = apiBasePath.replace(/\/+$/, '');
  const scopeQuery = scopeId ? `?siteId=${encodeURIComponent(String(scopeId))}` : '';
  const resolvedUploadUrl = uploadUrl.includes('?')
    ? `${uploadUrl}${scopeId ? `&siteId=${encodeURIComponent(String(scopeId))}` : ''}`
    : `${uploadUrl}${scopeQuery}`;
  const supportedFileAccept = extraFileAccept
    ? `${BASE_FILE_ACCEPT},${extraFileAccept}`
    : BASE_FILE_ACCEPT;

  const [opened, setOpened] = useState(false);
  const [suppressDrawerTransition, setSuppressDrawerTransition] = useState(false);
  const [configStatus, setConfigStatus] = useState<AgentConfigStatus | null>(null);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [conversations, setConversations] = useState<AgentConversationSummary[]>([]);
  const [loadingConvList, setLoadingConvList] = useState(false);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AgentMessageView[]>([]);
  const [loadingConv, setLoadingConv] = useState(false);

  const [inputValue, setInputValue] = useState('');
  const [selectionPopover, setSelectionPopover] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);
  const [attachments, setAttachments] = useState<AgentAttachment[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTimeline, setStreamingTimeline] = useState<TimelineEntry[]>([]);
  const [streamingPending, setStreamingPending] = useState<AgentPendingActionView[]>([]);
  const [streamingElapsedSec, setStreamingElapsedSec] = useState(0);
  const [runStatsByMessageId, setRunStatsByMessageId] = useState<Record<number, AgentRunStats>>({});
  const [timelineByMessageId, setTimelineByMessageId] = useState<Record<number, TimelineEntry[]>>({});
  const [agentThemeKey, setAgentThemeKey] = useState<LingGoThemeKey>('mtai');
  const [agentFontSize, setAgentFontSize] = useState<LingGoFontSizeKey>('md');
  const theme = LINGGO_THEMES[agentThemeKey] ?? LINGGO_THEMES.mtai;
  const [drawerWidth, setDrawerWidth] = useState<number>(DEFAULT_DRAWER_MIN_WIDTH);
  const [isResizingDrawer, setIsResizingDrawer] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const hasCustomWidthRef = useRef(false);
  const drawerWidthRef = useRef<number>(DEFAULT_DRAWER_MIN_WIDTH);

  const [confirmingActionId, setConfirmingActionId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{
    url: string;
    filename: string;
    isVideo?: boolean;
  } | null>(null);
  const [previewDoc, setPreviewDoc] = useState<AgentAttachment | null>(null);
  const [rewindingMessageId, setRewindingMessageId] = useState<number | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<LingGoSettingsTab>('billing');

  const openSettingsModal = useCallback((tab: LingGoSettingsTab = 'billing') => {
    setSettingsInitialTab(tab);
    setSettingsModalOpen(true);
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const detachingForSwitchRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<LingGoInlineQuoteInputHandle | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const messageAreaRef = useRef<HTMLDivElement | null>(null);
  const selectionPopoverRef = useRef<HTMLDivElement | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const loadedConvIdRef = useRef<number | null>(null);
  const savedScrollTopRef = useRef<number | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevOpenedRef = useRef<boolean>(false);
  const lastAutoScrolledConvIdRef = useRef<number | null>(null);
  const optimisticIdRef = useRef<number>(-1);
  const skipNextLoadConvIdRef = useRef<number | null>(null);
  const streamingRef = useRef(false);
  const streamingStartedAtRef = useRef<number>(0);
  const activeConvIdRef = useRef<number | null>(null);
  const attachToActiveRunRef = useRef<(convId: number, startedAt?: number) => Promise<void>>(
    async () => {}
  );
  const streamingTextRef = useRef('');
  const streamingTimelineRef = useRef<TimelineEntry[]>([]);
  const streamingToolsRef = useRef<AgentToolEvent[]>([]);
  const streamingPendingRef = useRef<AgentPendingActionView[]>([]);
  const verifyQueueRef = useRef<Promise<void>>(Promise.resolve());

  const onClientVerifyRequestRef = useRef(onClientVerifyRequest);
  const onDoneSideEffectRef = useRef(onDoneSideEffect);
  const onConfirmSideEffectRef = useRef(onConfirmSideEffect);
  onClientVerifyRequestRef.current = onClientVerifyRequest;
  onDoneSideEffectRef.current = onDoneSideEffect;
  onConfirmSideEffectRef.current = onConfirmSideEffect;

  useEffect(() => {
    drawerWidthRef.current = drawerWidth;
  }, [drawerWidth]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);

  const isConfigured = configStatus ? configStatus.configured : true;

  useEffect(() => {
    onStateChange?.({ isConfigured, isStreaming: streaming });
  }, [isConfigured, streaming, onStateChange]);

  const toggleSidebarOpen = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AGENT_SIDEBAR_OPEN_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateDrawerOpened = useCallback(
    (next: boolean) => {
      if (!next) {
        const el = scrollViewportRef.current;
        if (el) {
          savedScrollTopRef.current = el.scrollTop;
          isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 48;
        }
      }
      setSuppressDrawerTransition(false);
      setOpened(next);
      onOpenedChange?.(next);
      try {
        window.sessionStorage.setItem(AGENT_DRAWER_OPEN_SESSION_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
    },
    [onOpenedChange]
  );

  useLayoutEffect(() => {
    try {
      if (window.sessionStorage.getItem(AGENT_DRAWER_OPEN_SESSION_KEY) === '1') {
        setSuppressDrawerTransition(true);
        setLoadingConvList(true);
        setLoadingConv(true);
        setOpened(true);
        onOpenedChange?.(true);
      }
      const savedSidebar = window.localStorage.getItem(AGENT_SIDEBAR_OPEN_STORAGE_KEY);
      if (savedSidebar === '0') {
        setSidebarOpen(false);
      }
      const saved = window.localStorage.getItem(AGENT_THEME_STORAGE_KEY);
      if (saved === 'mtai' || saved === 'blue' || saved === 'teal' || saved === 'gold') {
        setAgentThemeKey(saved);
      }
      const savedFont = window.localStorage.getItem(AGENT_FONT_SIZE_STORAGE_KEY);
      if (savedFont === 'sm' || savedFont === 'md' || savedFont === 'lg' || savedFont === 'xl') {
        setAgentFontSize(savedFont);
      }
      const savedWidth = Number(window.localStorage.getItem(AGENT_DRAWER_WIDTH_STORAGE_KEY));
      if (Number.isFinite(savedWidth) && savedWidth >= DRAG_DRAWER_MIN_WIDTH) {
        hasCustomWidthRef.current = true;
        setDrawerWidth(clampDrawerWidth(savedWidth));
      } else {
        setDrawerWidth(getDefaultDrawerWidth());
      }
    } catch {
      setDrawerWidth(getDefaultDrawerWidth());
    }

    const onWindowResize = () => {
      if (!hasCustomWidthRef.current) {
        setDrawerWidth(getDefaultDrawerWidth());
      } else {
        setDrawerWidth((prev) => clampDrawerWidth(prev));
      }
    };
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, [onOpenedChange]);

  const handleResetDrawerWidth = () => {
    hasCustomWidthRef.current = false;
    const defW = getDefaultDrawerWidth();
    setDrawerWidth(defW);
    try {
      window.localStorage.removeItem(AGENT_DRAWER_WIDTH_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleDrawerResizeStart = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.detail >= 2) {
      handleResetDrawerWidth();
      return;
    }
    const startX = e.clientX;
    let moved = false;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;

    const onMouseMove = (moveEvt: MouseEvent) => {
      if (!moved) {
        if (Math.abs(moveEvt.clientX - startX) < 3) return;
        moved = true;
        setIsResizingDrawer(true);
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
      }
      const next = clampDrawerWidth(window.innerWidth - moveEvt.clientX);
      hasCustomWidthRef.current = true;
      setDrawerWidth(next);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (!moved) return;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setIsResizingDrawer(false);
      try {
        window.localStorage.setItem(AGENT_DRAWER_WIDTH_STORAGE_KEY, String(drawerWidthRef.current));
      } catch {
        // ignore
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleChangeTheme = (nextKey: LingGoThemeKey) => {
    setAgentThemeKey(nextKey);
    onThemeChange?.(nextKey);
    try {
      window.localStorage.setItem(AGENT_THEME_STORAGE_KEY, nextKey);
    } catch {
      // ignore
    }
  };

  const handleChangeFontSize = (nextSize: LingGoFontSizeKey) => {
    setAgentFontSize(nextSize);
    try {
      window.localStorage.setItem(AGENT_FONT_SIZE_STORAGE_KEY, nextSize);
    } catch {
      // ignore
    }
  };

  const syncTextSelection = useCallback(() => {
    if (typeof window === 'undefined') return;
    const container = messageAreaRef.current;
    if (!container) {
      setSelectionPopover(null);
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionPopover(null);
      return;
    }
    const anchorNode = sel.anchorNode;
    const focusNode = sel.focusNode;
    if (!anchorNode || !focusNode || !container.contains(anchorNode) || !container.contains(focusNode)) {
      setSelectionPopover(null);
      return;
    }
    const anchorEl = anchorNode.nodeType === Node.ELEMENT_NODE ? (anchorNode as Element) : anchorNode.parentElement;
    if (anchorEl?.closest('button, textarea, input')) {
      setSelectionPopover(null);
      return;
    }
    const raw = sel.toString().replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (raw.length < 2) {
      setSelectionPopover(null);
      return;
    }
    const capped = raw.length > 600 ? `${raw.slice(0, 600)}…` : raw;
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const fallbackRect = rect.width === 0 && rect.height === 0 ? range.getClientRects()[0] : rect;
    if (!fallbackRect || (fallbackRect.width === 0 && fallbackRect.height === 0)) {
      setSelectionPopover(null);
      return;
    }
    const top = Math.max(12, fallbackRect.top - 38);
    const left = Math.min(window.innerWidth - 72, Math.max(72, fallbackRect.left + fallbackRect.width / 2));
    setSelectionPopover({ text: capped, top, left });
  }, []);

  const handleApplyQuote = useCallback(() => {
    if (!selectionPopover) return;
    const selected = selectionPopover.text;
    setSelectionPopover(null);
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    window.setTimeout(() => {
      textareaRef.current?.insertQuote(selected);
    }, 0);
  }, [selectionPopover]);

  useEffect(() => {
    setSelectionPopover(null);
  }, [scopeId, activeConvId]);

  useEffect(() => {
    if (!opened) {
      setSelectionPopover(null);
      return;
    }
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionPopover(null);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (selectionPopoverRef.current?.contains(e.target as Node)) return;
      setSelectionPopover(null);
    };
    const handleScroll = () => {
      setSelectionPopover(null);
      const el = scrollViewportRef.current;
      if (!el) return;
      savedScrollTopRef.current = el.scrollTop;
      isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 48;
    };
    const viewport = scrollViewportRef.current;
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mousedown', handleMouseDown);
    viewport?.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mousedown', handleMouseDown);
      viewport?.removeEventListener('scroll', handleScroll);
    };
  }, [opened]);

  const prevScopeIdRef = useRef(scopeId);
  useEffect(() => {
    if (prevScopeIdRef.current === scopeId) return;
    prevScopeIdRef.current = scopeId;
    loadedConvIdRef.current = null;
    savedScrollTopRef.current = null;
    isNearBottomRef.current = true;
    lastAutoScrolledConvIdRef.current = null;
    abortRef.current?.abort();
    void Promise.resolve().then(() => {
      setConversations([]);
      setActiveConvId(null);
      setMessages([]);
      setErrorMsg(null);
      setStreamingText('');
      setStreamingTimeline([]);
      setStreamingPending([]);
      streamingRef.current = false;
      setStreaming(false);
    });
  }, [scopeId]);

  const jumpToBottom = useCallback(() => {
    const el = scrollViewportRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    } else {
      scrollBottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, []);

  const loadConversations = useCallback(
    async (selectId?: number | null) => {
      try {
        const res = await fetch(`${baseApi}/conversations${scopeQuery}`, { cache: 'no-store' });
        const json = (await res.json()) as {
          ok?: boolean;
          dbConfigured?: boolean;
          config?: AgentConfigStatus;
          conversations?: AgentConversationSummary[];
        };
        if (!res.ok || !json.ok) return;
        setDbConfigured(Boolean(json.dbConfigured));
        if (json.config) setConfigStatus(json.config);
        const list = Array.isArray(json.conversations) ? json.conversations : [];
        setConversations(list);

        if (selectId !== undefined) {
          setActiveConvId(selectId);
        } else if (list.length > 0) {
          setActiveConvId((prev) =>
            prev && list.some((c) => c.id === prev) ? prev : list[0].id
          );
        } else {
          setActiveConvId(null);
        }
      } catch {
        // ignore
      }
    },
    [baseApi, scopeQuery]
  );

  useEffect(() => {
    if (!openEventName) return;
    const handleOpenAgent = () => {
      updateDrawerOpened(true);
      window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 200);
    };
    window.addEventListener(openEventName, handleOpenAgent);
    return () => {
      window.removeEventListener(openEventName, handleOpenAgent);
    };
  }, [openEventName, updateDrawerOpened]);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    if (loadedConvIdRef.current === null) {
      setLoadingConvList(true);
    }
    fetch(`${baseApi}/conversations${scopeQuery}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        setLoadingConvList(false);
        if (!ok || !json?.ok) {
          setLoadingConv(false);
          return;
        }
        setDbConfigured(Boolean(json.dbConfigured));
        if (json.config) setConfigStatus(json.config as AgentConfigStatus);
        const list = Array.isArray(json.conversations)
          ? (json.conversations as AgentConversationSummary[])
          : [];
        setConversations(list);
        if (list.length > 0) {
          const prevId = activeConvIdRef.current;
          const target = prevId && list.some((c) => c.id === prevId) ? prevId : list[0].id;
          if (target !== prevId) {
            loadedConvIdRef.current = null;
            setLoadingConv(true);
            setActiveConvId(target);
          } else {
            setLoadingConv(false);
          }
        } else {
          loadedConvIdRef.current = null;
          setActiveConvId(null);
          setLoadingConv(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadingConvList(false);
        setLoadingConv(false);
      });
    return () => {
      active = false;
    };
  }, [opened, baseApi, scopeQuery]);

  useEffect(() => {
    if (!opened || !activeConvId) return;
    if (skipNextLoadConvIdRef.current === activeConvId || streamingRef.current) {
      if (skipNextLoadConvIdRef.current === activeConvId) {
        skipNextLoadConvIdRef.current = null;
      }
      loadedConvIdRef.current = activeConvId;
      return;
    }
    if (loadedConvIdRef.current === activeConvId) {
      return;
    }
    let active = true;
    fetch(`${baseApi}/conversations/${activeConvId}${scopeQuery}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        setLoadingConv(false);
        if (streamingRef.current) return;
        if (!ok || !json?.ok) {
          setErrorMsg((json?.message as string) || '加载对话历史失败');
          return;
        }
        loadedConvIdRef.current = activeConvId;
        setMessages(
          Array.isArray(json.messages) ? (json.messages as AgentMessageView[]) : []
        );
        const activeRun = json.activeRun as
          | { runId: string; startedAt: number; userMessageId: number }
          | null
          | undefined;
        if (activeRun) {
          void attachToActiveRunRef.current(activeConvId, activeRun.startedAt);
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadingConv(false);
        setErrorMsg('网络请求失败，无法加载历史消息');
      });
    return () => {
      active = false;
    };
  }, [opened, activeConvId, baseApi, scopeQuery]);

  useEffect(() => {
    if (!streaming) return;
    const started = streamingStartedAtRef.current || Date.now();
    setStreamingElapsedSec(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    const timer = window.setInterval(() => {
      setStreamingElapsedSec(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [streaming]);

  const rawShowConvListSkeleton = opened && loadingConvList && conversations.length === 0;
  const rawShowChatSkeleton =
    opened && (loadingConv || (loadingConvList && messages.length === 0));

  const showConvListSkeleton = useLoadingState(rawShowConvListSkeleton);
  const showChatSkeleton = useLoadingState(rawShowChatSkeleton) && !streaming;

  useLayoutEffect(() => {
    const justOpened = opened && !prevOpenedRef.current;
    prevOpenedRef.current = opened;
    if (!opened || showChatSkeleton) return;

    const isSameLoadedConv =
      activeConvId !== null && lastAutoScrolledConvIdRef.current === activeConvId;

    if (justOpened && isSameLoadedConv && savedScrollTopRef.current !== null) {
      const targetScrollTop = savedScrollTopRef.current;
      const restore = () => {
        const el = scrollViewportRef.current;
        if (el) el.scrollTop = targetScrollTop;
      };
      restore();
      const rafId = window.requestAnimationFrame(restore);
      const timerId = window.setTimeout(restore, 200);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
      };
    }

    if (!isSameLoadedConv) {
      lastAutoScrolledConvIdRef.current = activeConvId;
      isNearBottomRef.current = true;
      jumpToBottom();
      const rafId = window.requestAnimationFrame(() => {
        jumpToBottom();
        const el = scrollViewportRef.current;
        if (el) savedScrollTopRef.current = el.scrollTop;
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    if (isNearBottomRef.current) {
      jumpToBottom();
      const rafId = window.requestAnimationFrame(() => {
        jumpToBottom();
        const el = scrollViewportRef.current;
        if (el) savedScrollTopRef.current = el.scrollTop;
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [
    opened,
    activeConvId,
    showChatSkeleton,
    messages.length,
    streaming,
    streamingText,
    streamingTimeline,
    jumpToBottom,
  ]);

  const detachLocalStreamForSwitch = useCallback(() => {
    if (!streamingRef.current) return;
    detachingForSwitchRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    streamingRef.current = false;
    streamingTextRef.current = '';
    streamingTimelineRef.current = [];
    streamingToolsRef.current = [];
    streamingPendingRef.current = [];
    setStreaming(false);
    setStopping(false);
    setStreamingText('');
    setStreamingTimeline([]);
    setStreamingPending([]);
  }, []);

  const handleSelectConversation = useCallback(
    (nextId: number) => {
      if (nextId === activeConvId) return;
      detachLocalStreamForSwitch();
      loadedConvIdRef.current = null;
      savedScrollTopRef.current = null;
      isNearBottomRef.current = true;
      lastAutoScrolledConvIdRef.current = null;
      setErrorMsg(null);
      setLoadingConv(true);
      setMessages([]);
      setActiveConvId(nextId);
    },
    [activeConvId, detachLocalStreamForSwitch]
  );

  const handleCreateConversation = async () => {
    setErrorMsg(null);
    detachLocalStreamForSwitch();
    try {
      const res = await fetch(`${baseApi}/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastPath, siteId: scopeId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        conversation?: AgentConversationSummary;
        message?: string;
      };
      if (!res.ok || !json.ok || !json.conversation) {
        setErrorMsg(json.message || '创建新对话失败');
        return;
      }
      loadedConvIdRef.current = json.conversation.id;
      savedScrollTopRef.current = null;
      isNearBottomRef.current = true;
      lastAutoScrolledConvIdRef.current = json.conversation.id;
      setConversations((prev) => [json.conversation!, ...prev]);
      setActiveConvId(json.conversation.id);
      setMessages([]);
    } catch {
      setErrorMsg('创建新对话失败');
    }
  };

  const handleDeleteConversation = async (targetConvId?: number) => {
    const idToDelete = targetConvId ?? activeConvId;
    if (!idToDelete) return;
    const targetConv = conversations.find((c) => c.id === idToDelete);
    if (targetConv?.isRunning || (idToDelete === activeConvId && streaming)) return;
    setErrorMsg(null);
    try {
      const res = await fetch(`${baseApi}/conversations/${idToDelete}${scopeQuery}`, {
        method: 'DELETE',
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '删除对话失败');
        return;
      }
      const nextList = conversations.filter((c) => c.id !== idToDelete);
      setConversations(nextList);
      if (idToDelete === activeConvId) {
        loadedConvIdRef.current = null;
        savedScrollTopRef.current = null;
        isNearBottomRef.current = true;
        lastAutoScrolledConvIdRef.current = null;
        if (nextList.length === 0) {
          setActiveConvId(null);
          setMessages([]);
        } else {
          setLoadingConv(true);
          setMessages([]);
          setActiveConvId(nextList[0].id);
        }
      }
    } catch {
      setErrorMsg('删除对话失败');
    }
  };

  const handleUploadFile = async (file: File) => {
    const customRule = validateUploadFile?.(file) ?? null;
    if (customRule?.error) {
      setErrorMsg(customRule.error);
      return;
    }

    const isImage = customRule ? customRule.kind === 'image' : ALLOWED_IMAGE_TYPES.has(file.type);
    const isVideo = customRule ? customRule.kind === 'video' : ALLOWED_VIDEO_TYPES.has(file.type);
    const isFont = customRule?.kind === 'font';
    const uploadLabel = isFont ? '字体' : isVideo ? '视频' : isImage ? '图片' : '文档';

    if (!customRule) {
      if (isImage && file.size > MAX_IMAGE_BYTES) {
        setErrorMsg('图片体积不能超过 15 MB。');
        return;
      }
      if (isVideo && file.size > MAX_VIDEO_BYTES) {
        setErrorMsg('视频体积不能超过 100 MB。');
        return;
      }
      if (!isImage && !isVideo && file.size > MAX_DOC_BYTES) {
        setErrorMsg('单个文档体积不能超过 10 MB。');
        return;
      }
    }

    setUploadingImage(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);

      if (isFont || isImage || isVideo) {
        formData.append('folder', customRule?.folder ?? (isVideo ? 'videos' : 'agent'));
        const historyKey = customRule ? customRule.historyKey : 'agent:chat';
        if (historyKey) formData.append('historyKey', historyKey);
        const res = await fetch(resolvedUploadUrl, {
          method: 'POST',
          body: formData,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          url?: string;
          message?: string;
        };
        if (!res.ok || !json.ok || !json.url) {
          setErrorMsg(json.message || `${uploadLabel}上传失败`);
          return;
        }
        setAttachments((prev) => [
          ...prev,
          {
            kind: isFont ? 'font' : isVideo ? 'video' : 'image',
            filename: file.name,
            url: json.url!,
            contentType: customRule?.contentType ?? file.type,
            size: file.size,
          },
        ]);
      } else {
        const res = await fetch(`${baseApi}/parse-file${scopeQuery}`, {
          method: 'POST',
          body: formData,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          attachment?: AgentAttachment;
          message?: string;
        };
        if (!res.ok || !json.ok || !json.attachment) {
          setErrorMsg(json.message || '文档解析失败');
          return;
        }
        setAttachments((prev) => [...prev, json.attachment!]);
      }
    } catch {
      setErrorMsg(`${uploadLabel}${isFont || isImage || isVideo ? '上传' : '解析'}失败，请检查网络连接。`);
    } finally {
      setUploadingImage(false);
    }
  };

  const consumeAgentNdjsonStream = async (
    body: ReadableStream<Uint8Array>,
    initialConvId: number | null
  ): Promise<number | null> => {
    let resolvedConvId = initialConvId;
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleStreamEvent = (evt: AgentStreamEvent) => {
      if (evt.type === 'meta') {
        resolvedConvId = evt.conversationId;
        if (activeConvIdRef.current !== evt.conversationId) {
          skipNextLoadConvIdRef.current = evt.conversationId;
        }
        setActiveConvId(evt.conversationId);
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === evt.conversationId);
          const updatedItem: AgentConversationSummary = {
            id: evt.conversationId,
            title: evt.title,
            lastPath,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            isRunning: true,
          };
          if (!exists) return [updatedItem, ...prev];
          return prev.map((c) =>
            c.id === evt.conversationId
              ? { ...c, title: evt.title, updatedAt: new Date().toISOString(), isRunning: true }
              : c
          );
        });
        return;
      }

      if (evt.type === 'cancelled_pending') {
        const cancelledSet = new Set(evt.cancelledActionIds);
        setMessages((prev) =>
          prev.map((m) => ({
            ...m,
            pendingActions: m.pendingActions.map((pa) =>
              cancelledSet.has(pa.id) ? { ...pa, status: 'cancelled' } : pa
            ),
          }))
        );
        return;
      }

      if (evt.type === 'text_delta') {
        const nextText = streamingTextRef.current + evt.delta;
        streamingTextRef.current = nextText;
        setStreamingText(nextText);
        return;
      }

      if (evt.type === 'thinking_delta') {
        const prev = streamingTimelineRef.current;
        const last = prev[prev.length - 1];
        const nextTimeline: TimelineEntry[] =
          last && last.kind === 'thinking'
            ? [...prev.slice(0, -1), { ...last, content: last.content + evt.delta }]
            : [
                ...prev,
                {
                  kind: 'thinking',
                  id: `think_${prev.length}_${Date.now()}`,
                  content: evt.delta,
                },
              ];
        streamingTimelineRef.current = nextTimeline;
        setStreamingTimeline(nextTimeline);
        return;
      }

      if (evt.type === 'tool_start') {
        const newTool: AgentToolEvent = {
          callId: evt.callId,
          toolName: evt.toolName,
          title: evt.title,
          status: 'running',
        };
        streamingToolsRef.current = [...streamingToolsRef.current, newTool];
        const prev = streamingTimelineRef.current;
        const last = prev[prev.length - 1];
        const nextTimeline: TimelineEntry[] =
          last && last.kind === 'tools'
            ? [...prev.slice(0, -1), { ...last, events: [...last.events, newTool] }]
            : [
                ...prev,
                {
                  kind: 'tools',
                  id: `tools_${prev.length}_${Date.now()}`,
                  events: [newTool],
                },
              ];
        streamingTimelineRef.current = nextTimeline;
        setStreamingTimeline(nextTimeline);
        return;
      }

      if (evt.type === 'tool_result') {
        const prevTools = streamingToolsRef.current;
        const tIdx = prevTools.findIndex((t) => t.callId === evt.event.callId);
        streamingToolsRef.current =
          tIdx === -1
            ? [...prevTools, evt.event]
            : prevTools.map((t, i) => (i === tIdx ? evt.event : t));
        const prev = streamingTimelineRef.current;
        let updated = false;
        const nextTimeline = prev.map((entry) => {
          if (entry.kind !== 'tools') return entry;
          const eIdx = entry.events.findIndex((t) => t.callId === evt.event.callId);
          if (eIdx === -1) return entry;
          updated = true;
          return {
            ...entry,
            events: entry.events.map((t, i) => (i === eIdx ? evt.event : t)),
          };
        });
        if (!updated) {
          const last = nextTimeline[nextTimeline.length - 1];
          if (last && last.kind === 'tools') {
            nextTimeline[nextTimeline.length - 1] = {
              ...last,
              events: [...last.events, evt.event],
            };
          } else {
            nextTimeline.push({
              kind: 'tools',
              id: `tools_${nextTimeline.length}_${Date.now()}`,
              events: [evt.event],
            });
          }
        }
        streamingTimelineRef.current = nextTimeline;
        setStreamingTimeline(nextTimeline);
        return;
      }

      if (evt.type === 'pending_action') {
        const nextPending = [...streamingPendingRef.current, evt.action];
        streamingPendingRef.current = nextPending;
        setStreamingPending(nextPending);
        return;
      }

      if (evt.type === 'client_verify_request') {
        const verifier = onClientVerifyRequestRef.current;
        if (verifier) {
          verifyQueueRef.current = verifyQueueRef.current
            .catch(() => {})
            .then(async () => {
              const payload = await verifier({
                requestId: evt.requestId,
                previewUrl: evt.previewUrl,
                target: evt.target,
                viewport: evt.viewport,
                captureScreenshot: evt.captureScreenshot,
                testInteractions: evt.testInteractions,
              });
              await fetch(`${baseApi}/verify-callback`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  requestId: evt.requestId,
                  siteId: scopeId,
                  payload,
                }),
              }).catch(() => {});
            });
        }
        return;
      }

      if (evt.type === 'done') {
        if (evt.runStats && evt.assistantMessage?.id) {
          const stats = evt.runStats;
          const msgId = evt.assistantMessage.id;
          setRunStatsByMessageId((prev) => ({ ...prev, [msgId]: stats }));
        }
        if (streamingTimelineRef.current.length > 0 && evt.assistantMessage?.id) {
          const savedTimeline = streamingTimelineRef.current;
          const msgId = evt.assistantMessage.id;
          setTimelineByMessageId((prev) => ({ ...prev, [msgId]: savedTimeline }));
        }
        if (Array.isArray(evt.messages)) {
          setMessages(evt.messages);
        } else {
          setMessages((prev) => [...prev, evt.assistantMessage]);
        }
        streamingTextRef.current = '';
        streamingTimelineRef.current = [];
        streamingToolsRef.current = [];
        streamingPendingRef.current = [];
        setStreamingText('');
        setStreamingTimeline([]);
        setStreamingPending([]);
        onDoneSideEffectRef.current?.(evt);
        return;
      }

      if (evt.type === 'error') {
        setErrorMsg(evt.message);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nlIdx: number;
      while ((nlIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nlIdx).trim();
        buffer = buffer.slice(nlIdx + 1);
        if (!line) continue;
        try {
          const parsedEvt = JSON.parse(line) as AgentStreamEvent;
          handleStreamEvent(parsedEvt);
        } catch {
          // ignore
        }
      }
    }

    const tail = (buffer + decoder.decode()).trim();
    if (tail) {
      try {
        handleStreamEvent(JSON.parse(tail) as AgentStreamEvent);
      } catch {
        // ignore
      }
    }

    return resolvedConvId;
  };

  const reportClientError = useCallback(
    (payload: {
      source?: 'agent_chat' | 'api' | 'upload';
      level?: 'error' | 'warn';
      endpoint: string;
      errorCode?: string;
      message: string;
      stack?: string | null;
      httpStatus?: number | null;
      context?: Record<string, unknown>;
    }) => {
      if (!errorLogUrl) return;
      void fetch(`${errorLogUrl}${scopeQuery}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId: scopeId,
          source: payload.source ?? 'agent_chat',
          level: payload.level ?? 'error',
          endpoint: payload.endpoint,
          errorCode: payload.errorCode,
          message: payload.message,
          stack: payload.stack ?? undefined,
          httpStatus: payload.httpStatus ?? undefined,
          context: {
            ...payload.context,
            apiBasePath: baseApi,
            lastPath,
            clientOnline:
              typeof navigator !== 'undefined' ? navigator.onLine : undefined,
          },
        }),
      }).then(response => {
        if (!response.ok) console.warn('灵构错误上报失败', response.status);
      }).catch(() => console.warn('灵构错误上报网络异常'));
    },
    [scopeId, scopeQuery, baseApi, lastPath, errorLogUrl]
  );

  const tryRecoverConversationStream = async (
    convId: number,
    controller: AbortController,
    baselineLastMsgId: number | null
  ): Promise<{ recovered: boolean; convId: number; serverNeverReceived?: boolean }> => {
    const delays = [600, 1500];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (controller.signal.aborted) {
        return { recovered: false, convId };
      }
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, delays[attempt]);
        controller.signal.addEventListener(
          'abort',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
      if (controller.signal.aborted) {
        return { recovered: false, convId };
      }

      try {
        const streamRes = await fetch(
          `${baseApi}/conversations/${convId}/stream${scopeQuery}`,
          {
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        if (streamRes.ok && streamRes.body) {
          // 服务端 /stream 会从 run 起点重放所有事件，先清空本地已收缓冲避免重复
          streamingTextRef.current = '';
          streamingTimelineRef.current = [];
          streamingToolsRef.current = [];
          streamingPendingRef.current = [];
          setStreamingText('');
          setStreamingTimeline([]);
          setStreamingPending([]);

          const nextConvId = await consumeAgentNdjsonStream(streamRes.body, convId);
          return { recovered: true, convId: nextConvId ?? convId };
        }

        if (streamRes.status === 204) {
          const convRes = await fetch(
            `${baseApi}/conversations/${convId}${scopeQuery}`,
            {
              cache: 'no-store',
              signal: controller.signal,
            }
          );
          if (convRes.ok) {
            const convJson = (await convRes.json()) as {
              ok?: boolean;
              messages?: AgentMessageView[];
              activeRun?: { runId: string; startedAt: number } | null;
            };
            if (convJson.ok) {
              if (convJson.activeRun) {
                continue;
              }
              const remoteMsgs = Array.isArray(convJson.messages)
                ? convJson.messages
                : [];
              const lastRemote = remoteMsgs[remoteMsgs.length - 1];
              if (
                lastRemote &&
                lastRemote.role === 'assistant' &&
                lastRemote.id !== baselineLastMsgId
              ) {
                setMessages(remoteMsgs);
                return { recovered: true, convId };
              }
              if (!lastRemote || lastRemote.id === baselineLastMsgId) {
                return {
                  recovered: false,
                  convId,
                  serverNeverReceived: true,
                };
              }
            }
          }
        }
      } catch {
        // retry on next attempt
      }
    }
    return { recovered: false, convId };
  };

  const attachToActiveRun = async (convId: number, startedAt?: number) => {
    if (streamingRef.current) return;
    setErrorMsg(null);
    streamingRef.current = true;
    streamingStartedAtRef.current = startedAt || Date.now();
    streamingTextRef.current = '';
    streamingTimelineRef.current = [];
    streamingToolsRef.current = [];
    streamingPendingRef.current = [];
    setStreaming(true);
    setStopping(false);
    setStreamingElapsedSec(
      Math.max(0, Math.floor((Date.now() - streamingStartedAtRef.current) / 1000))
    );
    setStreamingText('');
    setStreamingTimeline([]);
    setStreamingPending([]);

    const controller = new AbortController();
    abortRef.current = controller;
    let resolvedConvId: number | null = convId;
    const baselineLastMsgId =
      messages.length > 0 ? messages[messages.length - 1].id : null;

    try {
      const res = await fetch(
        `${baseApi}/conversations/${convId}/stream${scopeQuery}`,
        {
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (res.status === 204 || !res.ok || !res.body) {
        return;
      }
      resolvedConvId = await consumeAgentNdjsonStream(res.body, convId);
      if (resolvedConvId) {
        void loadConversations(resolvedConvId);
      }
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError');
      if (!isAbort) {
        const rawErrMsg = err instanceof Error ? err.message : String(err);
        const rec = await tryRecoverConversationStream(
          convId,
          controller,
          baselineLastMsgId
        );
        if (rec.recovered) {
          reportClientError({
            source: 'agent_chat',
            level: 'warn',
            endpoint: `${baseApi}/conversations/${convId}/stream`,
            errorCode: 'CLIENT_STREAM_RECONNECTED',
            message: `前端重连流中断（${rawErrMsg}），已自动重连恢复`,
            stack: err instanceof Error ? err.stack : null,
            context: { conversationId: convId, phase: 'attachToActiveRun', recovered: true },
          });
          void loadConversations(rec.convId);
        } else {
          reportClientError({
            source: 'agent_chat',
            level: 'error',
            endpoint: `${baseApi}/conversations/${convId}/stream`,
            errorCode: 'CLIENT_STREAM_NETWORK_ERROR',
            message: `重新连接后台任务失败：${rawErrMsg}`,
            stack: err instanceof Error ? err.stack : null,
            context: { conversationId: convId, phase: 'attachToActiveRun', recovered: false },
          });
          setErrorMsg(err instanceof Error ? err.message : '重新连接后台任务失败');
        }
      }
    } finally {
      abortRef.current = null;
      streamingRef.current = false;
      streamingTextRef.current = '';
      streamingTimelineRef.current = [];
      streamingToolsRef.current = [];
      streamingPendingRef.current = [];
      setStreaming(false);
      setStopping(false);
      setStreamingText('');
      setStreamingTimeline([]);
      setStreamingPending([]);
    }
  };

  attachToActiveRunRef.current = attachToActiveRun;

  const handleSend = useCallback(
    async (overrideText?: string, overrideAttachments?: AgentAttachment[]) => {
      const text = (overrideText ?? inputValue).trim();
      if (!text || streaming) return;
      if (configStatus && !configStatus.configured) return;

      setErrorMsg(null);
      isNearBottomRef.current = true;
      streamingRef.current = true;
      streamingStartedAtRef.current = Date.now();
      streamingTextRef.current = '';
      streamingTimelineRef.current = [];
      streamingToolsRef.current = [];
      streamingPendingRef.current = [];
      setStreaming(true);
      setStopping(false);
      setStreamingElapsedSec(0);
      setStreamingText('');
      setStreamingTimeline([]);
      setStreamingPending([]);

      const sentAttachments = overrideAttachments ? [...overrideAttachments] : [...attachments];
      if (!overrideText) setInputValue('');
      setAttachments([]);

      const baselineLastMsgId =
        messages.length > 0 ? messages[messages.length - 1].id : null;

      const optimisticUserMsg: AgentMessageView = {
        id: optimisticIdRef.current--,
        conversationId: activeConvId ?? 0,
        role: 'user',
        content: text,
        callId: null,
        toolEvents: [],
        attachments: sentAttachments,
        pendingActions: [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUserMsg]);

      const controller = new AbortController();
      abortRef.current = controller;
      let resolvedConvId = activeConvId;

      try {
        const res = await fetch(`${baseApi}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteId: scopeId,
            ...(activeConvId ? { conversationId: activeConvId } : {}),
            message: text,
            attachments: sentAttachments,
            ...(pageContext ? { pageContext } : {}),
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          let errMessage = `请求失败（HTTP ${res.status}）`;
          try {
            const parsedErr = JSON.parse(errText) as { message?: string };
            if (parsedErr.message) errMessage = parsedErr.message;
          } catch {
            // keep default
          }
          reportClientError({
            source: 'agent_chat',
            level: 'error',
            httpStatus: res.status,
            endpoint: `${baseApi}/chat`,
            errorCode: `CLIENT_HTTP_${res.status}`,
            message: errMessage,
            context: {
              conversationId: activeConvId,
              phase: 'chat_response_not_ok',
              responseSnippet: errText.slice(0, 400),
            },
          });
          setErrorMsg(errMessage);
          setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
          if (!overrideText) setInputValue(text);
          if (sentAttachments.length > 0) setAttachments(sentAttachments);
          return;
        }

        if (!res.body) {
          reportClientError({
            source: 'agent_chat',
            level: 'error',
            endpoint: `${baseApi}/chat`,
            errorCode: 'CLIENT_EMPTY_STREAM_BODY',
            message: '服务端未返回流式响应体',
            context: { conversationId: activeConvId, phase: 'chat_no_body' },
          });
          setErrorMsg('服务端未返回流式响应体');
          return;
        }

        resolvedConvId = await consumeAgentNdjsonStream(res.body, resolvedConvId);

        if (resolvedConvId) {
          void loadConversations(resolvedConvId);
        }
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError');
        if (isAbort) {
          if (detachingForSwitchRef.current) {
            detachingForSwitchRef.current = false;
            return;
          }
          const partialText = streamingTextRef.current;
          const partialTimeline = streamingTimelineRef.current;
          const partialTools = streamingToolsRef.current;
          const partialPending = streamingPendingRef.current;
          if (partialText.trim() || partialTools.length > 0 || partialTimeline.length > 0) {
            const stoppedMsgId = optimisticIdRef.current--;
            if (partialTimeline.length > 0) {
              setTimelineByMessageId((prev) => ({ ...prev, [stoppedMsgId]: partialTimeline }));
            }
            setMessages((prev) => [
              ...prev,
              {
                id: stoppedMsgId,
                conversationId: resolvedConvId ?? activeConvId ?? 0,
                role: 'assistant',
                content: partialText.trim()
                  ? `${partialText}\n\n（已停止生成）`
                  : '（已停止生成）',
                callId: null,
                toolEvents: partialTools,
                attachments: [],
                pendingActions: partialPending,
                createdAt: new Date().toISOString(),
              },
            ]);
          }
        } else {
          const rawErrMsg = err instanceof Error ? err.message : String(err);
          const hadPartialOutput =
            Boolean(streamingTextRef.current.trim()) ||
            streamingTimelineRef.current.length > 0 ||
            streamingToolsRef.current.length > 0;

          if (resolvedConvId) {
            const rec = await tryRecoverConversationStream(
              resolvedConvId,
              controller,
              baselineLastMsgId
            );
            if (rec.recovered) {
              reportClientError({
                source: 'agent_chat',
                level: 'warn',
                endpoint: `${baseApi}/chat`,
                errorCode: 'CLIENT_STREAM_RECONNECTED',
                message: `前端流式连接中断（${rawErrMsg}），已自动重连恢复`,
                stack: err instanceof Error ? err.stack : null,
                context: {
                  conversationId: rec.convId,
                  phase: 'handleSend_catch',
                  hadPartialOutput,
                  recovered: true,
                },
              });
              void loadConversations(rec.convId);
              return;
            }
            if (rec.serverNeverReceived && !hadPartialOutput) {
              setMessages((prev) =>
                prev.filter((m) => m.id !== optimisticUserMsg.id)
              );
              if (!overrideText) setInputValue(text);
              if (sentAttachments.length > 0) setAttachments(sentAttachments);
            }
          } else if (!hadPartialOutput) {
            setMessages((prev) =>
              prev.filter((m) => m.id !== optimisticUserMsg.id)
            );
            if (!overrideText) setInputValue(text);
            if (sentAttachments.length > 0) setAttachments(sentAttachments);
          }

          reportClientError({
            source: 'agent_chat',
            level: 'error',
            endpoint: `${baseApi}/chat`,
            errorCode: 'CLIENT_NETWORK_ERROR',
            message: `前端对话请求/流式读取中断：${rawErrMsg}`,
            stack: err instanceof Error ? err.stack : null,
            context: {
              conversationId: resolvedConvId,
              phase: 'handleSend_catch',
              hadPartialOutput,
              recovered: false,
            },
          });
          setErrorMsg(err instanceof Error ? err.message : '发送失败，请重试');
        }
      } finally {
        abortRef.current = null;
        streamingRef.current = false;
        streamingTextRef.current = '';
        streamingTimelineRef.current = [];
        streamingToolsRef.current = [];
        streamingPendingRef.current = [];
        setStreaming(false);
        setStopping(false);
        setStreamingText('');
        setStreamingTimeline([]);
        setStreamingPending([]);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inputValue, streaming, configStatus, attachments, activeConvId, messages, baseApi, scopeId, pageContext, loadConversations, reportClientError]
  );

  useImperativeHandle(
    ref,
    () => ({
      sendMessage: (text: string, atts?: AgentAttachment[]) => handleSend(text, atts),
      setInput: setInputValue,
      setAttachments,
      openDrawer: () => updateDrawerOpened(true),
    }),
    [handleSend, updateDrawerOpened]
  );

  const handleStopStreaming = async () => {
    const convId = activeConvIdRef.current;
    setStopping(true);
    if (convId) {
      try {
        await fetch(`${baseApi}/conversations/${convId}/stop${scopeQuery}`, {
          method: 'POST',
        });
      } catch {
        abortRef.current?.abort();
      }
      window.setTimeout(() => {
        if (streamingRef.current) {
          abortRef.current?.abort();
        }
      }, 4000);
      return;
    }
    abortRef.current?.abort();
  };

  const handleRewindAndEdit = async (msg: AgentMessageView) => {
    if (!activeConvId || streaming || rewindingMessageId !== null || msg.id <= 0) return;
    setRewindingMessageId(msg.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`${baseApi}/conversations/${activeConvId}/rewind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: msg.id, siteId: scopeId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        messages?: AgentMessageView[];
        restored?: { content: string; attachments: AgentAttachment[] };
      };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '撤回消息失败');
        return;
      }
      if (Array.isArray(json.messages)) {
        setMessages(json.messages);
      }
      setInputValue(stripUserContent(json.restored?.content ?? msg.content));
      setAttachments(json.restored?.attachments ?? msg.attachments ?? []);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    } catch {
      setErrorMsg('网络请求失败，无法撤回该条消息。');
    } finally {
      setRewindingMessageId(null);
    }
  };

  const handlePendingDecision = async (
    actionId: number,
    decision: 'confirm' | 'cancel'
  ) => {
    if (confirmingActionId !== null) return;
    setConfirmingActionId(actionId);
    setErrorMsg(null);
    try {
      const res = await fetch(`${baseApi}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, decision, siteId: scopeId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        action?: AgentPendingActionView;
        writtenToDraft?: boolean;
        [key: string]: unknown;
      };

      if (json.action) {
        setMessages((prev) =>
          prev.map((m) => ({
            ...m,
            pendingActions: m.pendingActions.map((pa) =>
              pa.id === actionId ? json.action! : pa
            ),
          }))
        );
      }

      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '处理确认操作失败');
        return;
      }

      onConfirmSideEffectRef.current?.(json);
    } catch {
      setErrorMsg('网络请求失败，未能提交确认操作。');
    } finally {
      setConfirmingActionId(null);
    }
  };

  const showLeftSidebar = sidebarOpen && drawerWidth >= 520;
  const filteredConversations = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, sidebarSearch]);

  if (hidden) {
    return null;
  }

  return (
    <>
      {!opened && (() => {
        const hasRunningTask = streaming || conversations.some((c) => c.isRunning);
        return (
          <button
            type="button"
            onClick={() => updateDrawerOpened(true)}
            aria-label={hasRunningTask ? `打开 ${brandTitle}（后台任务执行中）` : `打开 ${brandTitle}`}
            title={hasRunningTask ? '后台任务执行中，点击查看' : `打开${wakeLabel}`}
            className={theme.wakeTabClass}
          >
            <LingGoMark
              framed
              className={`h-5 w-5 shrink-0 ${hasRunningTask ? 'bbg-linggo-breathe' : ''}`}
            />
            <span className="text-xs font-bold tracking-wider [writing-mode:vertical-rl]">
              {wakeLabel}
            </span>
          </button>
        );
      })()}

      <Drawer
        opened={opened}
        onClose={() => updateDrawerOpened(false)}
        keepMounted
        position="right"
        size={`${drawerWidth}px`}
        padding={0}
        classNames={{
          content: `bbg-linggo-font-scope bbg-linggo-font-${agentFontSize}`,
        }}
        transitionProps={{
          duration: suppressDrawerTransition ? 0 : 180,
        }}
        overlayProps={{
          transitionProps: {
            duration: suppressDrawerTransition ? 0 : 150,
          },
        }}
        title={
          <Group gap="xs" wrap="nowrap">
            <Tooltip label={showLeftSidebar ? '收起对话列表' : '展开对话列表'}>
              <ActionIcon
                size="sm"
                variant="subtle"
                color="gray"
                onClick={toggleSidebarOpen}
                aria-label={showLeftSidebar ? '收起对话列表' : '展开对话列表'}
              >
                {showLeftSidebar ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeft className="h-4 w-4" />
                )}
              </ActionIcon>
            </Tooltip>
            <LingGoMark
              framed
              className={`h-7 w-7 shrink-0 ${theme.iconClass} ${streaming ? 'bbg-linggo-breathe' : ''}`}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold leading-tight tracking-tight text-neutral-950 dark:text-[#ececea]">
                  {brandTitle}
                </span>
              </div>
              <div className="truncate text-[11px] text-neutral-500 dark:text-[#9b9b98]">
                {headerSubtitle ?? (scopeName ? `${scopeName} · 智能助手` : '智能对话助手')}
              </div>
            </div>
          </Group>
        }
        styles={{
          content: {
            position: 'relative',
            overflow: 'visible',
            ...(isResizingDrawer ? { transitionDuration: '0ms' } : {}),
          },
          header: {
            padding: '10px 14px',
            borderBottom: '1px solid var(--bbg-mtai-border, rgba(128,128,128,0.2))',
            minHeight: 56,
          },
          body: {
            display: 'flex',
            flexDirection: 'row',
            height: 'calc(100vh - 56px)',
            padding: 0,
            overflow: 'hidden',
          },
        }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={`拖动调整 ${brandTitle} 宽度（双击恢复默认）`}
          title="拖动调整宽度（双击恢复默认）"
          onMouseDown={handleDrawerResizeStart}
          onDoubleClick={handleResetDrawerWidth}
          className="group absolute bottom-0 left-0 top-0 z-50 w-3 -translate-x-1/2 cursor-col-resize select-none"
        >
          <div
            className={`mx-auto h-full w-[2px] transition-colors ${
              isResizingDrawer
                ? 'bg-blue-500/80'
                : 'bg-transparent group-hover:bg-blue-500/50'
            }`}
          />
        </div>

        {showLeftSidebar && (
          <div
            aria-label="对话历史"
            className="flex w-[212px] shrink-0 flex-col border-r border-neutral-200 bg-[#f7f6f2] dark:border-[#2a2a28] dark:bg-[#111110]"
          >
            <div className="p-2.5 pb-2">
              <div className="relative w-full">
                <Button
                  fullWidth
                  size="xs"
                  variant="light"
                  color={theme.mantineColor}
                  leftSection={<MessageSquarePlus className="h-3.5 w-3.5" />}
                  onClick={() => void handleCreateConversation()}
                  disabled={!dbConfigured}
                >
                  新建对话
                </Button>
                <LingGoDotPerimeterOverlay radius={6} hoverOnly disabled={!dbConfigured} />
              </div>
              {conversations.length > 5 && (
                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    placeholder="搜索对话…"
                    className="w-full rounded-md border border-neutral-200/90 bg-white/90 py-1 pl-6 pr-2 text-[11px] text-neutral-800 outline-none transition placeholder:text-neutral-400 focus:border-neutral-400 dark:border-[#2e2e2b] dark:bg-[#1e1e1c] dark:text-neutral-100 dark:focus:border-neutral-500"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-2.5 pb-1 text-[10px] font-medium text-neutral-400 dark:text-neutral-500">
              <span>历史对话</span>
              {conversations.length > 0 && (
                <span className="font-mono tabular-nums opacity-80">
                  [{String(conversations.length).padStart(2, '0')}]
                </span>
              )}
            </div>

            <div className="bbg-thin-scroll flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
              {showConvListSkeleton ? (
                renderConvListSkeleton ? (
                  renderConvListSkeleton()
                ) : (
                  <DefaultConvListSkeleton />
                )
              ) : filteredConversations.length === 0 ? (
                <div className="px-2 py-6 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
                  {sidebarSearch.trim() ? '无匹配对话' : '暂无历史对话'}
                </div>
              ) : (
                filteredConversations.map((c) => {
                  const isActive = c.id === activeConvId;
                  const isConvRunning = Boolean(c.isRunning || (isActive && streaming));
                  return (
                    <div
                      key={c.id}
                      onClick={() => handleSelectConversation(c.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectConversation(c.id);
                        }
                      }}
                      title={c.title}
                      className={`group relative flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'border-neutral-300 bg-white font-medium text-neutral-950 dark:border-[#3d3d3b] dark:bg-[#161615] dark:text-[#ececea]'
                          : 'border-transparent text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-[#9b9b98] dark:hover:bg-[#1a1a19] dark:hover:text-[#ececea]'
                      }`}
                    >
                      <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                      {isConvRunning ? (
                        <span
                          className="bbg-tj-led is-on is-blink"
                          title="后台运行中"
                        />
                      ) : c.hasPendingAction ? (
                        <span
                          className="bbg-tj-led is-off"
                          title="待确认操作"
                        />
                      ) : isActive ? (
                        <span
                          aria-hidden="true"
                          className="bbg-tj-led is-on"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="bbg-tj-led opacity-45"
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate text-[12px] leading-snug">
                        {c.title}
                      </span>
                      {!isConvRunning && (
                        <button
                          type="button"
                          aria-label={`删除对话 ${c.title}`}
                          title="删除对话"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteConversation(c.id);
                          }}
                          className="shrink-0 cursor-pointer rounded p-0.5 text-neutral-400 opacity-0 transition hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-neutral-200 p-2 dark:border-[#2a2a28]">
              <button
                type="button"
                onClick={() => openSettingsModal(isConfigured ? 'billing' : 'model')}
                className="relative flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-neutral-600 transition hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-[#9b9b98] dark:hover:bg-[#1a1a19] dark:hover:text-[#ececea]"
              >
                <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">设置 · 模型与费用</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#faf9f5] px-4 py-3 dark:bg-[#111110]">
          {!showLeftSidebar && (
            <Group justify="space-between" gap="xs" mb="xs" wrap="nowrap">
              <span className="relative inline-flex">
                <Button
                  size="compact-xs"
                  variant="light"
                  color={theme.mantineColor}
                  leftSection={<MessageSquarePlus className="h-3.5 w-3.5" />}
                  onClick={() => void handleCreateConversation()}
                  disabled={!dbConfigured}
                >
                  新建对话
                </Button>
                <LingGoDotPerimeterOverlay radius={6} hoverOnly disabled={!dbConfigured} />
              </span>
              <Tooltip label="设置（模型 · 费用 · 记录）">
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  onClick={() => openSettingsModal(isConfigured ? 'billing' : 'model')}
                  aria-label="设置"
                >
                  <Settings className="h-3.5 w-3.5" />
                </ActionIcon>
              </Tooltip>
            </Group>
          )}

          {!isConfigured && configStatus && (
            <Alert
              color="yellow"
              variant="light"
              mb="xs"
              icon={<AlertTriangle className="h-4 w-4" />}
            >
              <div className="space-y-1.5">
                <Text size="xs" fw={600}>
                  尚未完成 AI 平台配置，暂不可发送消息
                </Text>
                <Text size="xs">
                  缺失项：{configStatus.missing.join('、')}。可直接点击下方按钮配置并保存到数据库。
                </Text>
                <Button
                  size="compact-xs"
                  color="yellow"
                  leftSection={<Settings className="h-3 w-3" />}
                  onClick={() => openSettingsModal('model')}
                >
                  立即配置模型
                </Button>
              </div>
            </Alert>
          )}

          {bannerArea}

          {errorMsg && (
            <Alert
              color="red"
              variant="light"
              mb="xs"
              withCloseButton
              onClose={() => setErrorMsg(null)}
              icon={<AlertTriangle className="h-4 w-4" />}
            >
              <Text size="xs">{errorMsg}</Text>
            </Alert>
          )}

          <ScrollArea viewportRef={scrollViewportRef} className="flex-1 pr-2" type="auto" scrollbarSize={5} offsetScrollbars>
            <div ref={messageAreaRef} onMouseUp={syncTextSelection}>
              {showChatSkeleton ? (
                renderChatSkeleton ? (
                  renderChatSkeleton()
                ) : (
                  <DefaultChatSkeleton />
                )
              ) : messages.length === 0 && !streaming ? (
                <Stack gap="sm" py="md" px={4}>
                  <div className="relative rounded-2xl bg-white shadow-[0_12px_28px_-14px_rgba(0,0,0,0.08)] transition-transform duration-500 hover:-translate-y-0.5 dark:bg-[#161615] dark:shadow-[0_24px_48px_-20px_rgba(0,0,0,0.75)]">
                    <LingGoDotPerimeterOverlay radius={16} barSelector="[data-dot-bar]" />
                    <div data-dot-bar className="relative z-[1] flex h-10 items-center justify-between px-4">
                      <span className="font-mono text-[11px] font-light tracking-[0.08em] text-neutral-500 dark:text-[#9b9b98]">
                        {welcomeCard.codeLabel || 'NO.01 // AGENT'}
                      </span>
                      <span className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-neutral-500 dark:text-[#9b9b98]">
                        {isConfigured ? 'ONLINE' : 'OFFLINE'}
                        <span
                          aria-hidden="true"
                          className={`bbg-tj-led ${isConfigured ? 'is-on' : 'is-off'}`}
                        />
                      </span>
                    </div>

                    <div className="bbg-tj-empty-slot relative z-[1] mx-3 mt-3.5 flex h-[92px] items-center justify-center rounded-[10px]">
                      <LingGoMark className={`h-10 w-10 opacity-75 ${theme.iconClass}`} />
                      <span className="absolute bottom-2 left-2.5 rounded bg-white/90 px-1.5 py-0.5 font-mono text-[10px] font-light uppercase tracking-[0.08em] text-neutral-600 dark:bg-[#161615] dark:text-[#9b9b98]">
                        {welcomeCard.studioLabel || 'LINGGO STUDIO'}
                      </span>
                    </div>

                    <div className="relative z-[1] p-4 pt-3">
                      <div className="text-[15px] font-semibold tracking-tight text-neutral-950 dark:text-[#ececea]">
                        {welcomeCard.title}
                      </div>
                      <div className="bbg-tj-ruler my-3" aria-hidden="true" />
                      <dl className="space-y-0.5 text-xs">
                        {welcomeCard.items.map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-baseline gap-2 border-b border-dashed border-neutral-200/80 py-1.5 last:border-b-0 dark:border-[#2a2a28]"
                          >
                            <dt className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-neutral-500 dark:text-[#9b9b98]">
                              {k}
                            </dt>
                            <span className="bbg-tj-leader" aria-hidden="true" />
                            <dd className="m-0 truncate text-right font-mono text-[11.5px] font-light text-neutral-800 dark:text-[#ececea]">
                              {v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </div>

                  {welcomeCard.quickPrompts.length > 0 && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {welcomeCard.quickPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          disabled={!isConfigured || streaming}
                          onClick={() => void handleSend(prompt)}
                          className="group relative flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-left text-[12px] font-medium text-neutral-800 transition-transform duration-300 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#161615] dark:text-[#ececea]"
                        >
                          <LingGoDotPerimeterOverlay radius={8} />
                          <span className="bbg-tj-scan-btn pointer-events-none absolute inset-0 rounded-lg" aria-hidden="true" />
                          <span className="relative z-[1] truncate">{prompt}</span>
                          <span className="relative z-[1] flex shrink-0 items-center gap-1.5">
                            <span aria-hidden="true" className="bbg-tj-led is-on" />
                            <span className="font-mono text-xs font-light transition-transform duration-300 group-hover:translate-x-1">
                              →
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Stack>
              ) : (
                <Stack gap="sm" pb="md">
                  {(() => {
                    const grouped = buildDisplayMessageGroups(messages, streaming);
                    return grouped.map((item, gIdx) => {
                      if (item.kind === 'process_group') {
                        const nextItem = grouped[gIdx + 1];
                        if (
                          nextItem &&
                          nextItem.kind === 'message' &&
                          nextItem.msg.role === 'assistant' &&
                          timelineByMessageId[nextItem.msg.id]
                        ) {
                          return null;
                        }
                        const isInterruptedTail =
                          !streaming && gIdx === grouped.length - 1;
                        const hasDraftWriteInSteps = item.steps.some((s) =>
                          s.toolEvents.some((ev) => ev.writtenToDraft)
                        );
                        return (
                          <React.Fragment key={item.id}>
                            <CollapsedProcessGroup
                              steps={item.steps}
                              theme={theme}
                            />
                            {isInterruptedTail && (
                              <div className="rounded-xl border border-amber-300/80 bg-amber-50/75 p-2.5 text-xs dark:border-[#6e4e18] dark:bg-[#241c10]">
                                <div className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-neutral-700 dark:text-neutral-200">
                                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                  <span>
                                    上次执行意外中断（可能因服务重启或连接异常）
                                    {hasDraftWriteInSteps
                                      ? '，中断前已写入的改动已保留'
                                      : ''}
                                    。
                                  </span>
                                </div>
                                <div className="mt-2">
                                  <Button
                                    size="compact-xs"
                                    variant="light"
                                    color="orange"
                                    disabled={!isConfigured || streaming}
                                    onClick={() =>
                                      void handleSend(
                                        '刚才执行中途因刷新页面中断了，请基于当前最新状态继续完成刚才未完成的任务，并告诉我最终结果。'
                                      )
                                    }
                                  >
                                    继续完成上次任务
                                  </Button>
                                </div>
                              </div>
                            )}
                          </React.Fragment>
                        );
                      }
                      const { msg, originalIndex: msgIdx } = item;
                      const isUser = msg.role === 'user';
                      const isLatestAssistant = !isUser && msgIdx === messages.length - 1;
                      const parsedAssistant = isUser
                        ? null
                        : extractQuickActions(msg.content || '');
                      const userDisplayText = isUser ? stripUserContent(msg.content) : '';
                      const imageAttachmentsCount = msg.attachments.filter(
                        (att) => att.kind !== 'font' && !isDocumentAttachment(att) && !isVideoAttachment(att)
                      ).length;

                      const renderAttachmentChips = (alignRight: boolean) =>
                        msg.attachments.length > 0 ? (
                          <div
                            className={`flex flex-wrap gap-2 ${
                              alignRight ? 'max-w-[88%] justify-end' : 'mb-2 justify-start'
                            }`}
                          >
                            {msg.attachments.map((att, idx) =>
                              att.kind === 'font' ? (
                                <span
                                  key={`${att.filename}-${idx}`}
                                  title={att.filename}
                                  className="flex min-w-0 max-w-[230px] items-center gap-2 rounded-xl border border-current/20 px-2.5 py-2 text-xs"
                                >
                                  <FileText className="h-4 w-4 shrink-0" />
                                  <span className="truncate">{att.filename}</span>
                                </span>
                              ) : isDocumentAttachment(att) ? (
                                <button
                                  key={`${att.filename}-${idx}`}
                                  type="button"
                                  title={att.filename}
                                  onClick={() => setPreviewDoc(att)}
                                  className="flex max-w-[230px] cursor-pointer items-center gap-2 rounded-xl border border-neutral-200/90 bg-white/95 px-2.5 py-2 text-left shadow-xs transition hover:border-neutral-300 dark:border-white/10 dark:bg-[#1a1d24] dark:hover:border-white/20"
                                >
                                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neutral-100 dark:bg-white/5">
                                    {isSpreadsheetFilename(att.filename) ? (
                                      <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <FileText className="h-4 w-4 text-amber-600 dark:text-[#ffd31a]" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[11.5px] font-medium text-neutral-900 dark:text-neutral-100">
                                      {att.filename}
                                    </div>
                                    {att.summary && (
                                      <div className="truncate text-[10px] text-neutral-500 dark:text-neutral-400">
                                        {att.summary}
                                        {att.truncated ? ' · 已截断' : ''}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              ) : isVideoAttachment(att) ? (
                                <button
                                  key={`${att.url || att.filename}-${idx}`}
                                  type="button"
                                  title={att.filename}
                                  onClick={() =>
                                    att.url &&
                                    setPreviewMedia({
                                      url: att.url,
                                      filename: att.filename,
                                      isVideo: true,
                                    })
                                  }
                                  className="flex max-w-[230px] cursor-pointer items-center gap-2 rounded-xl border border-neutral-200/90 bg-white/95 px-2.5 py-2 text-left shadow-xs transition hover:border-neutral-300 dark:border-white/10 dark:bg-[#1a1d24] dark:hover:border-white/20"
                                >
                                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neutral-100 dark:bg-white/5">
                                    <Film className="h-4 w-4 text-amber-600 dark:text-[#ffd31a]" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[11.5px] font-medium text-neutral-900 dark:text-neutral-100">
                                      {att.filename}
                                    </div>
                                    <div className="text-[10px] text-neutral-500 dark:text-neutral-400">
                                      点击播放预览视频
                                    </div>
                                  </div>
                                </button>
                              ) : (
                                <button
                                  key={`${att.url || att.filename}-${idx}`}
                                  type="button"
                                  title={`点击查看大图：${att.filename}`}
                                  onClick={() =>
                                    att.url &&
                                    setPreviewMedia({ url: att.url, filename: att.filename })
                                  }
                                  className="group/img relative block cursor-pointer overflow-hidden rounded-xl border border-black/10 bg-black/5 shadow-xs transition hover:brightness-105 dark:border-white/10 dark:bg-white/5"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={att.url}
                                    alt={att.filename}
                                    className={
                                      imageAttachmentsCount === 1
                                        ? 'block max-h-40 w-auto max-w-[240px] object-cover'
                                        : 'block h-20 w-24 object-cover'
                                    }
                                  />
                                  <div className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2 pb-1 pt-3 text-left text-[10px] text-white opacity-0 transition-opacity group-hover/img:opacity-100">
                                    {att.filename}
                                  </div>
                                </button>
                              )
                            )}
                          </div>
                        ) : null;

                      if (isUser) {
                        return (
                          <div key={msg.id} className="group flex flex-col items-end gap-1.5">
                            {renderAttachmentChips(true)}
                            <div className="flex w-full items-end justify-end gap-1.5">
                              {msg.id > 0 && activeConvId && !streaming && (
                                <Tooltip label="撤回并重新编辑" position="left" withArrow>
                                  <ActionIcon
                                    size="xs"
                                    variant="subtle"
                                    color="gray"
                                    className="mb-1 shrink-0 opacity-45 transition-opacity group-hover:opacity-100 focus:opacity-100"
                                    loading={rewindingMessageId === msg.id}
                                    disabled={
                                      rewindingMessageId !== null && rewindingMessageId !== msg.id
                                    }
                                    onClick={() => void handleRewindAndEdit(msg)}
                                    aria-label="撤回并重新编辑"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                  </ActionIcon>
                                </Tooltip>
                              )}
                              {userDisplayText && (() => {
                                const blocks = parseUserQuoteBlocks(userDisplayText);
                                const hasQuote = blocks.some((b) => b.type === 'quote');
                                if (!hasQuote) {
                                  return (
                                    <div className={theme.userBubbleClass}>
                                      <LingGoDotPerimeterOverlay radius={16} hoverOnly />
                                      <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                                        {userDisplayText}
                                      </div>
                                    </div>
                                  );
                                }
                                return (
                                  <div className={theme.userBubbleClass}>
                                    <LingGoDotPerimeterOverlay radius={16} hoverOnly />
                                    <div className="flex flex-col gap-1.5">
                                      {blocks.map((block, idx) =>
                                        block.type === 'quote' ? (
                                          <div
                                            key={idx}
                                            title={block.content}
                                            className="inline-flex max-w-full items-start gap-1 rounded-[6px] border border-[#c7ddf5]/80 bg-[#e8f1fb]/80 px-2 py-0.5 text-[11.5px] leading-snug text-[#1d5fa7] dark:border-[#324660]/80 dark:bg-[#1f2c3d]/90 dark:text-[#7cc4ff]"
                                          >
                                            <span className="shrink-0 font-serif text-[13px] font-semibold leading-none opacity-85">
                                              “
                                            </span>
                                            <span className="line-clamp-2 whitespace-pre-wrap break-words">
                                              {block.content}
                                            </span>
                                          </div>
                                        ) : (
                                          <div
                                            key={idx}
                                            className="whitespace-pre-wrap break-words text-[13px] leading-relaxed"
                                          >
                                            {block.content}
                                          </div>
                                        )
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={msg.id} className="flex flex-col items-start">
                          <div className="w-full px-0.5 py-0.5 text-neutral-900 dark:text-neutral-100">
                            {renderAttachmentChips(false)}

                            {timelineByMessageId[msg.id] ? (
                              <InterleavedTimelineBlock
                                entries={timelineByMessageId[msg.id]}
                                pendingActions={msg.pendingActions}
                                isStreaming={false}
                                theme={theme}
                              />
                            ) : msg.thinking ? (
                              <InterleavedTimelineBlock
                                entries={[
                                  {
                                    kind: 'thinking',
                                    id: `msg_think_${msg.id}`,
                                    content: msg.thinking,
                                  },
                                  ...(msg.toolEvents.length > 0
                                    ? [
                                        {
                                          kind: 'tools' as const,
                                          id: `msg_tools_${msg.id}`,
                                          events: msg.toolEvents,
                                        },
                                      ]
                                    : []),
                                ]}
                                pendingActions={msg.pendingActions}
                                isStreaming={false}
                                theme={theme}
                              />
                            ) : (
                              <ToolEventsBlock
                                events={msg.toolEvents}
                                pendingActions={msg.pendingActions}
                                theme={theme}
                              />
                            )}

                            {(() => {
                              const truncatedInfo = extractTruncatedNotice(
                                parsedAssistant?.displayContent || ''
                              );
                              return (
                                <>
                                  {truncatedInfo.body && (
                                    <LingGoMarkdown content={truncatedInfo.body} />
                                  )}
                                  {truncatedInfo.noticeText && (
                                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50/75 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-200">
                                      <span>{truncatedInfo.noticeText}</span>
                                      <button
                                        type="button"
                                        disabled={streaming || !isConfigured}
                                        onClick={() => {
                                          void handleSend('继续');
                                        }}
                                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-400/80 bg-white px-2.5 py-1 text-[11.5px] font-medium text-amber-900 transition hover:bg-amber-100/80 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-400/40 dark:bg-[#1e1d1a] dark:text-amber-200 dark:hover:bg-amber-900/40"
                                      >
                                        继续生成
                                      </button>
                                    </div>
                                  )}
                                  {!streaming &&
                                    gIdx === grouped.length - 1 &&
                                    !truncatedInfo.body.trim() &&
                                    !truncatedInfo.noticeText &&
                                    msg.pendingActions.length === 0 &&
                                    msg.attachments.length === 0 &&
                                    (!parsedAssistant || parsedAssistant.actions.length === 0) && (
                                      <div className="mt-2.5 rounded-xl border border-amber-300/80 bg-amber-50/75 p-2.5 text-xs dark:border-amber-500/35 dark:bg-amber-950/30">
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-amber-900 dark:text-amber-200">
                                          <span>
                                            {msg.toolEvents.some((ev) => ev.writtenToDraft)
                                              ? '上一轮执行在中途中断（部分修改已写入草稿），尚未输出最终总结。'
                                              : '上一轮执行在中途中断，尚未输出最终回复。'}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={streaming || !isConfigured}
                                            onClick={() => {
                                              void handleSend(
                                                '刚才执行中途中断了，请基于当前最新状态继续完成刚才未完成的任务，并告诉我最终结果。'
                                              );
                                            }}
                                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-400/80 bg-white px-2.5 py-1 text-[11.5px] font-medium text-amber-900 transition hover:bg-amber-100/80 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-400/40 dark:bg-[#1e1d1a] dark:text-amber-200 dark:hover:bg-amber-900/40"
                                          >
                                            继续完成上次任务
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                </>
                              );
                            })()}

                            {isLatestAssistant &&
                              !streaming &&
                              parsedAssistant &&
                              parsedAssistant.actions.length > 0 && (() => {
                                const timelineEntries = timelineByMessageId[msg.id] ?? [];
                                const hasErrorTool =
                                  msg.toolEvents.some((ev) => ev.status === 'error') ||
                                  timelineEntries.some(
                                    (entry) =>
                                      entry.kind === 'tools' &&
                                      entry.events.some((ev) => ev.status === 'error')
                                  ) ||
                                  /执行异常|执行失败/.test(parsedAssistant.displayContent);
                                const hasDescriptions = parsedAssistant.actions.some((a) =>
                                  Boolean(a.description)
                                );

                                return (
                                  <div
                                    className={`relative mt-2.5 rounded-xl p-2.5 text-xs ${
                                      hasErrorTool
                                        ? 'bg-amber-50/75 dark:bg-[#241c10]'
                                        : 'bg-neutral-50/80 dark:bg-[#161615]'
                                    }`}
                                  >
                                    <LingGoDotPerimeterOverlay
                                      radius={12}
                                      tone={hasErrorTool ? 'amber' : 'default'}
                                    />
                                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">
                                      {hasErrorTool ? (
                                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                      ) : (
                                        <Sparkles className={`h-3.5 w-3.5 shrink-0 ${theme.iconClass}`} />
                                      )}
                                      <span>
                                        {hasErrorTool ? '异常处理 · 请选择下一步' : '可选下一步'}
                                      </span>
                                    </div>
                                    {hasDescriptions ? (
                                      <div className="space-y-1.5">
                                        {parsedAssistant.actions.map((act, idx) => (
                                          <button
                                            key={`${act.label}-${idx}`}
                                            type="button"
                                            disabled={!isConfigured || streaming}
                                            onClick={() => void handleSend(act.message)}
                                            className={`group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                              hasErrorTool
                                                ? 'border-amber-300/90 bg-white/90 hover:border-amber-500 hover:bg-amber-50/60 dark:border-[#5e461c] dark:bg-[#171511] dark:hover:border-amber-400/80 dark:hover:bg-[#221c12]'
                                                : 'border-neutral-300/90 bg-white/90 hover:border-neutral-500 hover:bg-neutral-50 dark:border-[#3d3d3b] dark:bg-[#131313] dark:hover:border-[#9b9b98] dark:hover:bg-[#1a1a19]'
                                            }`}
                                          >
                                            <div className="min-w-0 flex-1">
                                              <div className="text-[12px] font-medium text-neutral-900 dark:text-neutral-100">
                                                {act.label}
                                              </div>
                                              {act.description && (
                                                <div className="mt-0.5 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">
                                                  {act.description}
                                                </div>
                                              )}
                                            </div>
                                            <Send className="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-700 dark:group-hover:text-neutral-200" />
                                          </button>
                                        ))}
                                      </div>
                                    ) : (
                                      <div className="flex flex-wrap gap-1.5">
                                        {parsedAssistant.actions.map((act, idx) => (
                                          <Button
                                            key={`${act.label}-${idx}`}
                                            size="compact-xs"
                                            variant="light"
                                            color={hasErrorTool ? 'orange' : theme.mantineColor}
                                            disabled={!isConfigured || streaming}
                                            onClick={() => void handleSend(act.message)}
                                          >
                                            {act.label}
                                          </Button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                            {msg.pendingActions.map((action) => (
                              <LingGoPendingActionCard
                                key={action.id}
                                action={action}
                                submittingId={confirmingActionId}
                                describePendingAction={describePendingAction}
                                renderPendingActionPreview={renderPendingActionPreview}
                                onDecision={(id, decision) =>
                                  void handlePendingDecision(id, decision)
                                }
                              />
                            ))}
                          </div>
                          {(runStatsByMessageId[msg.id] ?? msg.runStats) && (() => {
                            const st = (runStatsByMessageId[msg.id] ?? msg.runStats)!;
                            return (
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 font-mono text-[10px] font-light tabular-nums tracking-[0.04em] text-neutral-400 dark:text-[#636360]">
                                <span>{st.model}</span>
                                <span>/</span>
                                <span>{formatRunDuration(st.durationMs)}</span>
                                {st.totalTokens > 0 && (
                                  <>
                                    <span>/</span>
                                    <span>
                                      {formatTokenCount(st.inputTokens)} IN · {formatTokenCount(st.outputTokens)} OUT ({formatTokenCount(st.totalTokens)})
                                    </span>
                                  </>
                                )}
                                {st.steps > 1 && (
                                  <>
                                    <span>/</span>
                                    <span>{st.steps} STEPS</span>
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    });
                  })()}

                  {streaming && (
                    <div className="flex flex-col items-start">
                      <div className="w-full px-0.5 py-0.5 text-neutral-900 dark:text-neutral-100">
                        {!streamingText && (
                          <AgentThinkingIndicator
                            model={configStatus?.model}
                            elapsedSec={streamingElapsedSec}
                            timeline={streamingTimeline}
                            accentClass={theme.iconClass}
                          />
                        )}
                        <InterleavedTimelineBlock
                          entries={streamingTimeline}
                          pendingActions={streamingPending}
                          isStreaming={true}
                          theme={theme}
                        />
                        {streamingText && (
                          <div className="mt-2">
                            <LingGoMarkdown
                              content={extractQuickActions(streamingText).displayContent}
                            />
                          </div>
                        )}
                        {streamingPending.map((action) => (
                          <LingGoPendingActionCard
                            key={action.id}
                            action={action}
                            submittingId={confirmingActionId}
                            describePendingAction={describePendingAction}
                            renderPendingActionPreview={renderPendingActionPreview}
                            onDecision={(id, decision) =>
                              void handlePendingDecision(id, decision)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  <div ref={scrollBottomRef} />
                </Stack>
              )}
            </div>
          </ScrollArea>

          <div className="mt-2 border-t border-neutral-200 pt-2.5 dark:border-[#2a2a28]">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.url || att.filename}-${idx}`}
                    className="relative flex items-center gap-1.5 rounded-lg border border-[#e6dfd0] bg-[#fcfbf7] p-1.5 pr-6 text-[11px] dark:border-[#323642] dark:bg-[#1f2128]"
                  >
                    {att.kind === 'font' ? (
                      <>
                        <FileText className="h-4 w-4 shrink-0" />
                        <span className="max-w-[160px] truncate" title={att.filename}>
                          {att.filename}
                        </span>
                      </>
                    ) : isDocumentAttachment(att) ? (
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(att)}
                        className="flex cursor-pointer items-center gap-1.5 text-left hover:opacity-85"
                      >
                        {isSpreadsheetFilename(att.filename) ? (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-amber-600 dark:text-[#ffd31a]" />
                        )}
                        <div className="max-w-[160px]">
                          <div className="truncate font-medium">{att.filename}</div>
                          {att.summary && (
                            <div className="truncate text-[10px] text-neutral-500 dark:text-neutral-400">
                              {att.summary}
                            </div>
                          )}
                        </div>
                      </button>
                    ) : isVideoAttachment(att) ? (
                      <button
                        type="button"
                        onClick={() =>
                          att.url &&
                          setPreviewMedia({
                            url: att.url,
                            filename: att.filename,
                            isVideo: true,
                          })
                        }
                        className="flex cursor-pointer items-center gap-1.5 text-left hover:opacity-85"
                      >
                        <Film className="h-4 w-4 shrink-0 text-amber-600 dark:text-[#ffd31a]" />
                        <span className="max-w-[140px] truncate">{att.filename}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          att.url &&
                          setPreviewMedia({ url: att.url, filename: att.filename })
                        }
                        className="flex cursor-pointer items-center gap-1.5 text-left hover:opacity-85"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={att.url}
                          alt={att.filename}
                          className="h-8 w-8 rounded object-cover"
                        />
                        <span className="max-w-[120px] truncate">{att.filename}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="移除附件"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute right-1 top-1 rounded p-0.5 text-neutral-400 hover:text-neutral-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={supportedFileAccept}
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                for (const f of files) {
                  void handleUploadFile(f);
                }
              }}
            />

            {selectionPill && (
              <div className={theme.selectionPillClass}>
                <span className="truncate">
                  当前选中：<span className="font-semibold">{selectionPill.label}</span>
                </span>
                <button
                  type="button"
                  aria-label="取消关联当前选中"
                  onClick={selectionPill.onClear}
                  className="shrink-0 cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            <LingGoInlineQuoteInput
              ref={textareaRef}
              isStreaming={streaming}
              placeholder={
                isConfigured
                  ? inputPlaceholder ||
                    '输入指令（Enter 发送，Shift+Enter 换行，支持粘贴截图或上传 Excel / Word / PDF / Markdown）...'
                  : '请先点击右上角「设置」填写 AI 参数'
              }
              value={inputValue}
              onChange={setInputValue}
              disabled={!isConfigured || streaming}
              onPasteImages={(files) => {
                for (const imgFile of files) {
                  void handleUploadFile(imgFile);
                }
              }}
              onSubmit={() => {
                void handleSend();
              }}
            />

            <Group justify="space-between" align="center" mt="xs">
              <Group gap="xs">
                <Tooltip label="上传文件">
                  <ActionIcon
                    size="md"
                    variant="default"
                    loading={uploadingImage}
                    disabled={!isConfigured || streaming}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="上传文件"
                  >
                    <Plus className="h-4 w-4" />
                  </ActionIcon>
                </Tooltip>
                {toolbarLeftExtra}
              </Group>

              {streaming ? (
                <span key="linggo-stop-btn" className="relative inline-flex">
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    loading={stopping}
                    leftSection={<Square className="h-3.5 w-3.5" />}
                    onClick={() => void handleStopStreaming()}
                  >
                    {stopping ? '正在停止' : '停止生成'}
                  </Button>
                  {!stopping && (
                    <LingGoDotPerimeterOverlay radius={6} active tone="red" />
                  )}
                </span>
              ) : (
                <span key="linggo-send-btn" className="relative inline-flex">
                  <Button
                    size="xs"
                    color={theme.mantineColor}
                    disabled={!isConfigured || !inputValue.trim()}
                    leftSection={<Send className="h-3.5 w-3.5" />}
                    onClick={() => void handleSend()}
                  >
                    发送
                  </Button>
                </span>
              )}
            </Group>
          </div>
        </div>
      </Drawer>

      {opened && selectionPopover && (
        <div
          ref={selectionPopoverRef}
          style={{ top: selectionPopover.top, left: selectionPopover.left }}
          className="fixed z-[600] -translate-x-1/2"
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleApplyQuote}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-neutral-300/90 bg-white px-2.5 py-1 text-[11.5px] font-medium text-neutral-900 shadow-[0_6px_20px_rgba(0,0,0,0.16)] transition hover:bg-neutral-50 dark:border-[#3a3a36] dark:bg-[#1f1f1d] dark:text-neutral-100 dark:shadow-[0_6px_20px_rgba(0,0,0,0.5)] dark:hover:bg-[#2a2a27]"
          >
            <Quote className="h-3 w-3" />
            <span>引用提问</span>
          </button>
        </div>
      )}

      {renderMediaPreview ? (
        renderMediaPreview(previewMedia, () => setPreviewMedia(null))
      ) : (
        <Modal
          opened={Boolean(previewMedia)}
          onClose={() => setPreviewMedia(null)}
          centered
          size="xl"
          zIndex={400}
          title={previewMedia?.filename || '媒体预览'}
        >
          {previewMedia &&
            (previewMedia.isVideo ? (
              <video src={previewMedia.url} controls className="max-h-[75vh] w-full rounded-lg" />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewMedia.url}
                alt={previewMedia.filename}
                className="mx-auto max-h-[75vh] w-auto rounded-lg object-contain"
              />
            ))}
        </Modal>
      )}

      <Modal
        opened={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        centered
        size="xl"
        zIndex={400}
        title={
          <Group gap="xs">
            <span className="text-sm font-semibold">
              {previewDoc?.filename || '文档内容预览'}
            </span>
            {previewDoc?.summary && (
              <Badge size="xs" color="yellow" variant="light">
                {previewDoc.summary}
              </Badge>
            )}
            {previewDoc?.truncated && (
              <Badge size="xs" color="orange" variant="light">
                已截断
              </Badge>
            )}
          </Group>
        }
      >
        {previewDoc && (
          <pre className="bbg-thin-scroll max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[#ece6d8] bg-[#fcfbf7] p-3 font-mono text-xs leading-relaxed text-neutral-800 dark:border-[#2e323d] dark:bg-[#141519] dark:text-neutral-200">
            {previewDoc.extractedText || '（无提取文本）'}
          </pre>
        )}
      </Modal>

      <LingGoSettingsModal
        opened={settingsModalOpen}
        initialTab={settingsInitialTab}
        onClose={() => setSettingsModalOpen(false)}
        apiBasePath={baseApi}
        activeSiteId={scopeId}
        activeSiteName={scopeName}
        showScopeFilter={showScopeFilter}
        agentThemeKey={agentThemeKey}
        onChangeTheme={handleChangeTheme}
        agentFontSize={agentFontSize}
        onChangeFontSize={handleChangeFontSize}
        drawerWidth={drawerWidth}
        onResetDrawerWidth={handleResetDrawerWidth}
        onConfigSaved={(status) => setConfigStatus(status)}
        onSelectConversation={(convId) => {
          handleSelectConversation(convId);
        }}
      />

      {extraPortals}
    </>
  );
});

export default LingGoDrawer;
