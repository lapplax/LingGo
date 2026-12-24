'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  DOT_TRANSITION_MS,
  DOT_WIPE_EVENT,
  DotWipeOverlay,
  triggerDotWipe,
} from '@/components/linggo/LingGoDotWipeOverlay';

export {
  DOT_TRANSITION_MS,
  DOT_WIPE_EVENT,
  DotWipeOverlay,
  triggerDotWipe,
};

const DotTransitionContext = createContext<boolean>(false);

/**
 * 统一过渡态 Provider（对齐 mt.ai tabTransitioning 机制）：
 * 路由切换或首屏进入时，在 600ms 扫光窗口内让子页面无缝保持 1:1 骨架屏过渡。
 */
export function DotTransitionProvider({
  isTransitioning,
  children,
}: {
  isTransitioning: boolean;
  children: React.ReactNode;
}) {
  return (
    <DotTransitionContext.Provider value={isTransitioning}>
      {children}
    </DotTransitionContext.Provider>
  );
}

/**
 * 客户端数据加载态协调 Hook（防闪烁延迟策略 + 路由过渡衔接）：
 * 1. 若处于外层路由/首屏 600ms 扫光窗口内，直接无缝衔接骨架屏，不重复触发二次扫光；
 * 2. 快速响应（< delayShowMs，默认 120ms）直接直出真实内容，消除 600ms 人为阻塞；
 * 3. 若超过 delayShowMs 仍在加载，才显示骨架屏并至少保持 minInitialMs（默认 220ms）避免闪烁。
 */
export function useDotMatrixLoadingState(
  rawLoading: boolean,
  minInitialMs = 220,
  triggerWipe = true,
  delayShowMs = 120
): boolean {
  const isRouteTransitioning = useContext(DotTransitionContext);
  const shownAtRef = useRef<number>(
    rawLoading && (delayShowMs <= 0 || isRouteTransitioning) ? Date.now() : 0
  );
  const prevRawLoadingRef = useRef<boolean>(rawLoading);
  const [holdLoading, setHoldLoading] = useState<boolean>(
    rawLoading && (delayShowMs <= 0 || isRouteTransitioning)
  );

  useEffect(() => {
    const wasLoading = prevRawLoadingRef.current;
    prevRawLoadingRef.current = rawLoading;

    if (rawLoading) {
      if (isRouteTransitioning || delayShowMs <= 0) {
        if (!shownAtRef.current) shownAtRef.current = Date.now();
        setHoldLoading(true);
        if (triggerWipe && !wasLoading && !isRouteTransitioning) {
          triggerDotWipe();
        }
        return;
      }

      if (holdLoading) return;

      const delayTimer = window.setTimeout(() => {
        shownAtRef.current = Date.now();
        setHoldLoading(true);
        if (triggerWipe && !isRouteTransitioning) {
          triggerDotWipe();
        }
      }, delayShowMs);
      return () => window.clearTimeout(delayTimer);
    }

    if (!shownAtRef.current) {
      setHoldLoading(false);
      return;
    }

    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, minInitialMs - elapsed);
    if (remaining <= 0) {
      shownAtRef.current = 0;
      setHoldLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      shownAtRef.current = 0;
      setHoldLoading(false);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [
    rawLoading,
    minInitialMs,
    isRouteTransitioning,
    triggerWipe,
    delayShowMs,
    holdLoading,
  ]);

  return holdLoading || isRouteTransitioning;
}



/**
 * 六边形点阵扫波画布（参考 mt.ai HexDotWaveCanvas）
 */
export function HexDotWaveCanvas({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const STEP = 14;
    const rowH = STEP * 0.866;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let raf = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      const rect = (parent ?? canvas).getBoundingClientRect();
      const nextW = Math.max(1, Math.round(rect.width));
      const nextH = Math.max(1, Math.round(rect.height));
      const nextDpr = Math.min(2, window.devicePixelRatio || 1);
      if (nextW === W && nextH === H && nextDpr === dpr) return;
      W = nextW;
      H = nextH;
      dpr = nextDpr;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement ?? canvas);

    const t0 = performance.now();
    const draw = (now: number) => {
      const bodyStyle = getComputedStyle(document.body);
      const fg = bodyStyle.color || '#171717';
      const elapsed = reduced ? 0.35 : ((now - t0) / 1450) % 1;
      const waveX = (elapsed * 1.45 - 0.22) * W;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const base = new Path2D();
      const lit = new Path2D();
      const band = Math.max(90, W * 0.22);

      for (let y = rowH / 2, row = 0; y < H; y += rowH, row++) {
        for (let x = row % 2 ? STEP / 2 : 0; x < W + STEP; x += STEP) {
          const dist = Math.abs(x - waveX + (y - H / 2) * 0.32);
          const k = Math.max(0, 1 - dist / band);
          const pulse = k * k * (3 - 2 * k);
          if (pulse > 0.18) {
            const r = 1.0 + pulse * 2.15;
            lit.moveTo(x + r, y);
            lit.arc(x, y, r, 0, Math.PI * 2);
          } else {
            const r = 0.95;
            base.moveTo(x + r, y);
            base.arc(x, y, r, 0, Math.PI * 2);
          }
        }
      }

      const isDark =
        document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark';
      const isBlueTheme =
        document.documentElement.getAttribute('data-admin-theme') === 'blue';
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.14;
      ctx.fill(base);
      ctx.fillStyle = isBlueTheme
        ? isDark
          ? '#60a5fa'
          : '#2563eb'
        : fg;
      ctx.globalAlpha = isBlueTheme ? 0.78 : 0.72;
      ctx.fill(lit);
      ctx.globalAlpha = 1;

      if (!reduced) {
        raf = requestAnimationFrame(draw);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`absolute inset-0 block h-full w-full ${className}`}
    />
  );
}

/**
 * 右下角悬浮 24 格点阵同步胶囊（参考 mt.ai FloatingDotSyncPill）
 */
export function FloatingDotSyncPill({ label = '正在加载页面…' }: { label?: string }) {
  const CELLS = 24;
  const [step, setStep] = useState(4);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStep(12);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((prev) => (prev >= CELLS ? 2 : prev + 1));
    }, 65);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[450] w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-neutral-200/90 bg-white/92 px-3.5 py-2.5 text-neutral-900 shadow-lg backdrop-blur-md dark:border-[#2e2e2b] dark:bg-[#1a1a19]/92 dark:text-neutral-100">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="bbg-dot-led text-neutral-900 dark:text-[#f5f5f3]" />
          <span className="truncate font-mono text-[11px] tracking-wide">{label}</span>
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-neutral-400 dark:text-neutral-500">
          {String(step).padStart(2, '0')}/{CELLS}
        </span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span
          className="bbg-dot-bar flex-1 text-neutral-900 dark:text-[#f5f5f3]"
          aria-hidden="true"
        >
          {Array.from({ length: CELLS }).map((_, idx) => (
            <i key={idx} className={idx < step ? 'is-on' : undefined} />
          ))}
        </span>
      </div>
    </div>
  );
}

/**
 * 骨架块（点阵底纹 + 扫光，参考 mt.ai Skeleton）
 */
export function DotSkeletonBox({
  className = '',
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      style={style}
      className={`bbg-dot-slot bbg-skeleton-shimmer rounded-md bg-neutral-200/45 dark:bg-white/[0.05] ${className}`}
    />
  );
}

/**
 * 记住真实内容区的渲染高度（写入 sessionStorage），
 * 下次加载态原位点阵占位直接按上次真实像素高度铺开，彻底消除高度跳动。
 */
export function useRememberedHeight(
  storageKey: string,
  active: boolean
): {
  measureRef: RefObject<HTMLDivElement | null>;
  rememberedHeight: number | null;
} {
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [rememberedHeight, setRememberedHeight] = useState<number | null>(null);

  useEffect(() => {
    try {
      const raw = Number(window.sessionStorage.getItem(storageKey));
      if (Number.isFinite(raw) && raw >= 60 && raw <= 4000) {
        setRememberedHeight(Math.round(raw));
      } else {
        setRememberedHeight(null);
      }
    } catch {
      setRememberedHeight(null);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!active) return;
    const el = measureRef.current;
    if (!el) return;

    const record = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h >= 60 && h <= 4000) {
        setRememberedHeight((prev) => (prev === h ? prev : h));
        try {
          window.sessionStorage.setItem(storageKey, String(h));
        } catch {
          // ignore storage errors
        }
      }
    };

    record();
    const ro = new ResizeObserver(record);
    ro.observe(el);
    return () => ro.disconnect();
  }, [storageKey, active]);

  return { measureRef, rememberedHeight };
}

/**
 * 原位点阵舞台占位（用于真实容器内 loading 态，与真实内容共享同一套布局与尺寸）
 */
export function DotMatrixStagePlaceholder({
  className = '',
  style,
  gridLines = 6,
}: {
  className?: string;
  style?: React.CSSProperties;
  gridLines?: number;
}) {
  return (
    <div
      aria-hidden="true"
      style={style}
      className={`bbg-dot-slot relative w-full overflow-hidden rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] ${className}`}
    >
      {gridLines > 0 && (
        <div className="pointer-events-none absolute inset-x-5 inset-y-5 flex flex-col justify-between opacity-25">
          {Array.from({ length: gridLines }).map((_, i) => (
            <div key={i} className="border-t border-neutral-400/60 dark:border-white/25" />
          ))}
        </div>
      )}
      <HexDotWaveCanvas />
    </div>
  );
}

export type DotSkeletonVariant = 'default' | 'table' | 'canvas' | 'canvas-global' | 'form' | 'hub';

export type AdminSkeletonPreset =
  | 'default'
  | 'hub'
  | 'lottery'
  | 'prereg'
  | 'logs'
  | 'mcp'
  | 'canvas'
  | 'canvas-global'
  | 'canvas-settings'
  | 'overview'
  | 'news'
  | 'games'
  | 'jobs'
  | 'milestones'
  | 'media'
  | 'home'
  | 'about'
  | 'header'
  | 'footer'
  | 'content';

interface SkeletonPresetConfig {
  variant: DotSkeletonVariant;
  title?: string;
  subtitle?: string;
  tabs?: string[];
  kpis?: string[];
  columns?: string[];
  formCards?: { title: string; fields: string[] }[];
}

const PRESET_CONFIGS: Record<AdminSkeletonPreset, SkeletonPresetConfig> = {
  default: {
    variant: 'table',
    columns: ['名称', '类型', '状态', '更新时间', '操作'],
  },
  hub: {
    variant: 'hub',
    title: 'BBGame 应用中心',
    subtitle: '选择官网、画布活动页或 S 级独立站进入独立管理工作台',
  },
  lottery: {
    variant: 'table',
    title: '抽奖奖池与 CDKey 码池',
    subtitle:
      '配置活动奖品权重与原子库存、批量导入 CDKey 兑换码、脱敏核验中奖流水及审计导出实物收件表',
    tabs: ['奖池与权重库存', 'CDKey 码池导入', '中奖流水与收件表'],
    columns: ['奖池 (poolKey)', '奖品名称', '类型', '权重 / 占比', '库存', '状态', '操作'],
  },
  prereg: {
    variant: 'table',
    title: '预约与计数管理',
    subtitle: '查看预约基数与里程碑进度、脱敏核验预约名单及审计导出 CSV',
    kpis: ['真实预约总数', '展示预约基数', '今日新增预约', '里程碑进度'],
    tabs: ['预约名单', '里程碑配置', '导出记录'],
    columns: ['ID', '玩家（脱敏）', '区号 / 地区', '渠道来源', '预约时间'],
  },
  logs: {
    variant: 'table',
    title: '操作记录与审计日志',
    subtitle: '追踪后台手动配置、AI 助手与 MCP 协作的所有变更轨迹与预览状态',
    tabs: ['后台手动', 'AI 助手', 'MCP 协作', '全部记录'],
    columns: ['时间', '来源', '操作人', '模块 / 动作', '变更摘要'],
  },
  mcp: {
    variant: 'table',
    title: 'AI 协作 (MCP)',
    subtitle: '管理 MCP 接入令牌、工具能力目录与外部 Agent 协作配置',
    kpis: ['服务状态', '可用工具数', '当前站点模式', '审计记录'],
    columns: ['工具名称', '所属分组', '权限级别', '说明'],
  },
  canvas: {
    variant: 'canvas',
    title: '画布编辑器',
  },
  'canvas-global': {
    variant: 'canvas-global',
    title: '画布编辑器',
  },
  'canvas-settings': {
    variant: 'form',
    title: 'SEO 与埋点配置',
    subtitle: '配置活动页标题、TDK 描述、社交分享卡片与统计埋点脚本',
    formCards: [
      { title: '基础 SEO 元信息', fields: ['页面标题 (Title)', '页面描述 (Description)', '关键词 / Canonical'] },
      { title: '分享卡片与统计埋点', fields: ['社交分享图 (OG Image)', 'GA / GTM / Pixel ID', '自定义头部脚本'] },
    ],
  },
  overview: {
    variant: 'table',
    title: '控制台概览',
    subtitle: '当前站点内容健康度、待发布草稿与最近运营变更总览',
    kpis: ['已配置模块', '待发布草稿', '最新动态', '游戏产品'],
    columns: ['模块', '当前状态', '最近更新', '操作'],
  },
  news: {
    variant: 'table',
    title: '最新动态管理',
    subtitle: '管理官网新闻公告、多语言正文、封面图与发布状态',
    tabs: ['全部动态', '已发布', '草稿'],
    columns: ['标题', '分类', '语言', '发布日期', '状态', '操作'],
  },
  games: {
    variant: 'table',
    title: '游戏产品管理',
    subtitle: '维护游戏矩阵、宣传素材、平台下载链接与展示排序',
    columns: ['游戏名称', '标签 / 类型', '排序', '状态', '操作'],
  },
  jobs: {
    variant: 'table',
    title: '加入我们 · 职位管理',
    subtitle: '管理招聘岗位分类、工作地点、岗位职责与投递配置',
    columns: ['职位名称', '所属类别', '工作地点', '状态', '操作'],
  },
  milestones: {
    variant: 'table',
    title: '发展历程 · 大事记',
    subtitle: '按时间轴维护公司里程碑事件与多语言描述',
    columns: ['年份 / 时间', '里程碑标题', '多语言状态', '操作'],
  },
  media: {
    variant: 'table',
    title: '媒体资源库',
    subtitle: '集中管理上传的图片、视频与静态素材资源',
    columns: ['预览', '文件名', '目录', '大小', '上传时间'],
  },
  home: {
    variant: 'form',
    title: '首页配置',
    subtitle: '编辑首屏主视觉、核心模块文案与多语言内容',
    formCards: [
      { title: '首屏主视觉', fields: ['主标题', '副标题', '背景素材与按钮'] },
      { title: '展示区块配置', fields: ['区块标题', '说明文案', '跳转链接'] },
    ],
  },
  about: {
    variant: 'form',
    title: '公司介绍配置',
    subtitle: '编辑企业愿景、团队介绍与品牌理念文案',
    formCards: [
      { title: '品牌概述', fields: ['板块标题', '核心简介', '展示配图'] },
      { title: '企业文化与优势', fields: ['文化标题', '正文描述', '补充信息'] },
    ],
  },
  header: {
    variant: 'form',
    title: '导航栏配置',
    subtitle: '维护顶部 Logo、导航菜单项与多语言切换入口',
    formCards: [
      { title: '品牌标识', fields: ['站点 Logo', '品牌名称', '跳转路径'] },
      { title: '导航菜单项', fields: ['菜单文案', '链接地址', '显示状态'] },
    ],
  },
  footer: {
    variant: 'form',
    title: '页脚配置',
    subtitle: '编辑版权声明、友情链接、联系方式与社媒入口',
    formCards: [
      { title: '版权与备案信息', fields: ['版权文案', '联系邮箱', '地址信息'] },
      { title: '快捷链接与社媒', fields: ['分组标题', '链接列表', '社媒图标'] },
    ],
  },
  content: {
    variant: 'form',
    title: '页面文案配置',
    subtitle: '按多语言统一管理公共文案与提示文本',
    formCards: [
      { title: '基础文案', fields: ['文案键名', '中文内容', '英文 / 繁体内容'] },
      { title: '扩展配置', fields: ['分组标识', '说明备注', '生效状态'] },
    ],
  },
};

const ROW_STATUS_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#94a3b8'];

function GridlinedDotWave({ className = 'h-28' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`bbg-dot-slot relative w-full overflow-hidden rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] ${className}`}
    >
      <div className="pointer-events-none absolute inset-x-4 inset-y-3 flex flex-col justify-between opacity-30">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="border-t border-neutral-400/60 dark:border-white/25" />
        ))}
      </div>
      <HexDotWaveCanvas />
    </div>
  );
}

function MultiColumnTableSkeleton({
  columns,
  rows = 5,
}: {
  columns: string[];
  rows?: number;
}) {
  const colCount = Math.max(3, Math.min(columns.length, 7));
  const visibleCols = columns.slice(0, colCount);

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--bbg-skel-card-border)]">
      <div
        className="grid items-center gap-3 border-b border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] px-3.5 py-2 text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
        style={{
          gridTemplateColumns: `minmax(120px, 1.4fr) repeat(${colCount - 1}, minmax(64px, 1fr))`,
        }}
      >
        {visibleCols.map((col, idx) => (
          <span key={col} className={idx === colCount - 1 ? 'text-right' : 'truncate'}>
            {col}
          </span>
        ))}
      </div>
      <div className="divide-y divide-[var(--bbg-skel-card-border)]">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="grid items-center gap-3 px-3.5 py-2.5"
            style={{
              gridTemplateColumns: `minmax(120px, 1.4fr) repeat(${colCount - 1}, minmax(64px, 1fr))`,
            }}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-[2px] opacity-65"
                style={{
                  backgroundColor: ROW_STATUS_COLORS[rowIdx % ROW_STATUS_COLORS.length],
                }}
              />
              <DotSkeletonBox
                className="h-3.5"
                style={{ width: `${66 + ((rowIdx * 13) % 28)}%` }}
              />
            </span>
            {visibleCols.slice(1).map((col, colIdx) => {
              const isLast = colIdx === visibleCols.length - 2;
              const isBadgeCol = col.includes('类型') || col.includes('状态') || col.includes('来源');
              return (
                <DotSkeletonBox
                  key={col}
                  className={
                    isLast
                      ? 'ml-auto h-5 w-14 rounded-md'
                      : isBadgeCol
                        ? 'h-5 w-16 rounded-full'
                        : 'h-3.5'
                  }
                  style={
                    isLast || isBadgeCol
                      ? undefined
                      : { width: `${55 + (((rowIdx + colIdx) * 17) % 35)}%` }
                  }
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 整页点阵骨架加载视图（对齐 mt.ai 最新 1:1 结构保真骨架屏：
 * 保留真实页面标题/标签/指标名/表头，仅动态数据位点阵扫光 + 网格线六边形扫波 + 右下角 24 格同步胶囊）
 */
export function DotMatrixPageSkeleton({
  label = '正在加载页面…',
  showFloatingPill = true,
  compact = false,
  variant,
  preset = 'default',
  title,
  subtitle,
  hubCardCount = 6,
}: {
  label?: string;
  showFloatingPill?: boolean;
  compact?: boolean;
  variant?: DotSkeletonVariant;
  preset?: AdminSkeletonPreset;
  title?: string;
  subtitle?: string;
  hubCardCount?: number;
}) {
  const cfg = PRESET_CONFIGS[preset] ?? PRESET_CONFIGS.default;
  const resolvedVariant = variant ?? cfg.variant;
  const resolvedTitle = title ?? cfg.title;
  const resolvedSubtitle = subtitle ?? cfg.subtitle;
  const columns = cfg.columns ?? PRESET_CONFIGS.default.columns!;

  if (resolvedVariant === 'hub') {
    const count = Math.max(1, Math.min(12, hubCardCount));
    const hubCards = (
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="flex flex-col justify-between rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-5"
          >
            <div className="flex flex-col gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <DotSkeletonBox className="h-4 w-16 rounded-full" />
                  <DotSkeletonBox className="h-4 w-14 rounded-full" />
                </div>
                <DotSkeletonBox className="mt-2 h-6 w-40" />
                <DotSkeletonBox className="mt-1 h-4 w-28" />
              </div>
              <div className="border-t border-[var(--bbg-skel-card-border)]" />
              <div className="flex flex-col gap-1.5">
                <DotSkeletonBox className="h-4 w-4/5" />
                <DotSkeletonBox className="h-4 w-3/4" />
                <DotSkeletonBox className="h-4 w-1/2" />
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-2.5">
              <DotSkeletonBox className="h-9 w-full rounded-md" />
              <div className="grid grid-cols-3 gap-2.5">
                <DotSkeletonBox className="h-[30px] w-full rounded-md" />
                <DotSkeletonBox className="h-[30px] w-full rounded-md" />
                <DotSkeletonBox className="h-[30px] w-full rounded-md" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );

    if (compact) {
      return (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="w-full"
        >
          {showFloatingPill && <FloatingDotSyncPill label={label} />}
          {hubCards}
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex min-h-screen w-full flex-col"
      >
        {showFloatingPill && <FloatingDotSyncPill label={label} />}
        <div className="border-b border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
            <div className="flex items-center gap-3">
              <DotSkeletonBox className="h-10 w-10 rounded-full" />
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-neutral-900/85 dark:text-neutral-100/85">
                    {resolvedTitle || 'BBGame 应用中心'}
                  </span>
                  <span className="rounded-full border border-[var(--bbg-skel-accent-border)] bg-[var(--bbg-skel-accent-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--bbg-skel-accent)]">
                    Multi-Site Hub
                  </span>
                </div>
                <span className="text-xs text-neutral-500/80 dark:text-neutral-400/80">
                  {resolvedSubtitle || '选择官网、画布活动页或 S 级独立站进入独立管理工作台'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <DotSkeletonBox className="h-8 w-24 rounded-lg" />
              <DotSkeletonBox className="h-8 w-16 rounded-lg" />
              <DotSkeletonBox className="h-8 w-20 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-6 py-6 lg:py-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <DotSkeletonBox className="h-9 w-64 max-w-full rounded-md" />
              <DotSkeletonBox className="h-9 w-36 rounded-md" />
              <DotSkeletonBox className="h-9 w-32 rounded-md" />
            </div>
            <DotSkeletonBox className="h-4 w-24" />
          </div>
          {hubCards}
        </div>
      </div>
    );
  }

  if (resolvedVariant === 'canvas') {
    const canvasWorkspace = (
      <div className="flex w-full flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-5 border-b border-[var(--bbg-skel-card-border)] text-xs">
            <span className="border-b-2 border-[var(--bbg-skel-accent)] pb-2 font-medium text-neutral-900 dark:text-neutral-100">
              页面
            </span>
            <span className="pb-2 font-medium text-neutral-400 dark:text-neutral-500">全局</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DotSkeletonBox className="h-[30px] w-[128px] rounded-md" />
            <DotSkeletonBox className="h-[30px] w-[152px] rounded-md" />
            <DotSkeletonBox className="h-[30px] w-[72px] rounded-md" />
            <DotSkeletonBox className="h-[30px] w-[86px] rounded-md" />
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[196px_minmax(0,1fr)]">
          {/* 左栏：精简页面目录 */}
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-2.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                页面目录
              </span>
              <DotSkeletonBox className="h-3.5 w-6 rounded-full" />
            </div>
            <div className="flex flex-col gap-1.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                    idx === 0
                      ? 'border-[var(--bbg-skel-accent-border)] bg-[var(--bbg-skel-accent-bg)]'
                      : 'border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]'
                  }`}
                >
                  <DotSkeletonBox className="h-3.5 w-28" />
                  <DotSkeletonBox className="h-2.5 w-10" />
                </div>
              ))}
            </div>
          </div>

          {/* 主栏：精简单行状态顶条 + 超大 16:9 画布舞台点阵扫波 */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <DotSkeletonBox className="h-4 w-28" />
                <span className="hidden text-xs text-neutral-400 sm:inline dark:text-neutral-500">
                  点击画布元素即可选中
                </span>
                <DotSkeletonBox className="h-6 w-28 rounded-md" />
              </div>
              <DotSkeletonBox className="h-7 w-32 rounded-md" />
            </div>

            <div className="rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-3">
              <div className="bbg-dot-slot relative aspect-[16/9] min-h-[340px] w-full overflow-hidden rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]">
                <div className="pointer-events-none absolute inset-x-5 inset-y-5 flex flex-col justify-between opacity-25">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="border-t border-neutral-400/60 dark:border-white/25" />
                  ))}
                </div>
                <HexDotWaveCanvas />
              </div>
            </div>
          </div>
        </div>
      </div>
    );

    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="w-full"
      >
        {showFloatingPill && <FloatingDotSyncPill label={label} />}
        {canvasWorkspace}
      </div>
    );
  }

  if (resolvedVariant === 'canvas-global') {
    const globalLayers = ['顶部导航栏', '悬浮侧栏', '全局页脚'];
    const globalWorkspace = (
      <div className="flex w-full flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-5 border-b border-[var(--bbg-skel-card-border)] text-xs">
            <span className="pb-2 font-medium text-neutral-400 dark:text-neutral-500">页面</span>
            <span className="border-b-2 border-[var(--bbg-skel-accent)] pb-2 font-semibold text-neutral-900 dark:text-neutral-100">
              全局
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DotSkeletonBox className="h-[30px] w-[128px] rounded-md" />
            <DotSkeletonBox className="h-[30px] w-[72px] rounded-md" />
            <DotSkeletonBox className="h-[30px] w-[86px] rounded-md" />
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[216px_minmax(0,1fr)]">
          {/* 左栏：精简全局目录 + 弹窗皮肤库 */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-3">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                全局目录
              </span>
              <div className="flex flex-col gap-1.5">
                {globalLayers.map((layerName, idx) => (
                  <div
                    key={layerName}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                      idx === 0
                        ? 'border-[var(--bbg-skel-accent-border)] bg-[var(--bbg-skel-accent-bg)]'
                        : 'border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]'
                    }`}
                  >
                    <span className="text-xs text-neutral-700 dark:text-neutral-200">
                      {layerName}
                    </span>
                    <DotSkeletonBox className="h-4 w-10 rounded-full" />
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-[var(--bbg-skel-card-border)]" />

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                弹窗皮肤库
              </span>
              <div className="flex flex-col gap-1.5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-1 rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] px-2.5 py-2"
                  >
                    <DotSkeletonBox className="h-3.5 w-28" />
                    <DotSkeletonBox className="h-2.5 w-20" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 主栏：精简单行顶条 + 宽屏实时视觉预览 */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <DotSkeletonBox className="h-4 w-24" />
                <DotSkeletonBox className="h-6 w-28 rounded-md" />
              </div>
              <DotSkeletonBox className="h-6 w-20 rounded-md" />
            </div>
            <div className="bbg-dot-slot relative aspect-[16/9] min-h-[360px] w-full overflow-hidden rounded-lg border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]">
              <div className="pointer-events-none absolute inset-x-5 inset-y-5 flex flex-col justify-between opacity-25">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="border-t border-neutral-400/60 dark:border-white/25" />
                ))}
              </div>
              <HexDotWaveCanvas />
            </div>
          </div>
        </div>
      </div>
    );

    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="w-full"
      >
        {showFloatingPill && <FloatingDotSyncPill label={label} />}
        {globalWorkspace}
      </div>
    );
  }

  if (compact) {

    if (resolvedVariant === 'form') {
      const formCards = cfg.formCards ?? [
        { title: '基础配置', fields: ['标题', '副标题', '描述内容'] },
        { title: '扩展设置', fields: ['素材资源', '状态开关', '补充参数'] },
      ];
      return (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="flex w-full flex-col gap-4 py-1"
        >
          {showFloatingPill && <FloatingDotSyncPill label={label} />}
          <div className="grid gap-4 lg:grid-cols-2">
            {formCards.map((card) => (
              <div
                key={card.title}
                className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4"
              >
                <div className="text-sm font-semibold text-neutral-800/85 dark:text-neutral-200/85">
                  {card.title}
                </div>
                {card.fields.map((fieldLabel, idx) => (
                  <div key={fieldLabel} className="flex flex-col gap-1.5">
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {fieldLabel}
                    </span>
                    <DotSkeletonBox
                      className={idx === card.fields.length - 1 ? 'h-20 w-full' : 'h-9 w-full'}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4">
            <GridlinedDotWave className="h-24" />
          </div>
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex w-full flex-col gap-3 py-1"
      >
        {showFloatingPill && <FloatingDotSyncPill label={label} />}

        {cfg.tabs && cfg.tabs.length > 0 && (
          <div className="flex flex-wrap items-center gap-4 border-b border-[var(--bbg-skel-card-border)] pb-2 text-xs">
            {cfg.tabs.map((tabLabel, idx) => (
              <span
                key={tabLabel}
                className={`inline-flex items-center gap-1.5 pb-0.5 font-medium ${
                  idx === 0
                    ? 'text-neutral-900 dark:text-neutral-100'
                    : 'text-neutral-400 dark:text-neutral-500'
                }`}
              >
                <span>{tabLabel}</span>
                <DotSkeletonBox className="h-3.5 w-6 rounded-full" />
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DotSkeletonBox className="h-3.5 w-72 max-w-full" />
            <DotSkeletonBox className="h-7 w-24 rounded-md" />
          </div>
          <GridlinedDotWave className="h-24" />
          <MultiColumnTableSkeleton columns={columns} rows={4} />
        </div>
      </div>
    );
  }


  if (resolvedVariant === 'form') {
    const formCards = cfg.formCards ?? [
      { title: '基础配置', fields: ['标题', '副标题', '描述内容'] },
      { title: '扩展设置', fields: ['素材资源', '状态开关', '补充参数'] },
    ];
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex w-full flex-col gap-4 py-1"
      >
        {showFloatingPill && <FloatingDotSyncPill label={label} />}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            {resolvedTitle ? (
              <h1 className="text-xl font-bold tracking-tight text-neutral-900/80 dark:text-neutral-100/80">
                {resolvedTitle}
              </h1>
            ) : (
              <DotSkeletonBox className="h-7 w-48" />
            )}
            {resolvedSubtitle ? (
              <p className="text-xs text-neutral-500/80 dark:text-neutral-400/80">
                {resolvedSubtitle}
              </p>
            ) : (
              <DotSkeletonBox className="h-3.5 w-80 max-w-full" />
            )}
          </div>
          <div className="flex items-center gap-2">
            <DotSkeletonBox className="h-8 w-24 rounded-lg" />
            <DotSkeletonBox className="h-8 w-24 rounded-lg" />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {formCards.map((card) => (
            <div
              key={card.title}
              className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4"
            >
              <div className="text-sm font-semibold text-neutral-800/85 dark:text-neutral-200/85">
                {card.title}
              </div>
              {card.fields.map((fieldLabel, idx) => (
                <div key={fieldLabel} className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {fieldLabel}
                  </span>
                  <DotSkeletonBox
                    className={idx === card.fields.length - 1 ? 'h-20 w-full' : 'h-9 w-full'}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4">
          <GridlinedDotWave className="h-24" />
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex w-full flex-col gap-4 py-1"
    >
      {showFloatingPill && <FloatingDotSyncPill label={label} />}

      {/* 顶部真实标题/副标题 + 右侧操作按钮骨架 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          {resolvedTitle ? (
            <h1 className="text-xl font-bold tracking-tight text-neutral-900/80 dark:text-neutral-100/80">
              {resolvedTitle}
            </h1>
          ) : (
            <DotSkeletonBox className="h-7 w-52" />
          )}
          {resolvedSubtitle ? (
            <p className="text-xs text-neutral-500/80 dark:text-neutral-400/80">
              {resolvedSubtitle}
            </p>
          ) : (
            <DotSkeletonBox className="h-3.5 w-80 max-w-full" />
          )}
        </div>
        <div className="flex items-center gap-2">
          <DotSkeletonBox className="h-8 w-24 rounded-full" />
          <DotSkeletonBox className="h-8 w-24 rounded-lg" />
          <DotSkeletonBox className="h-8 w-24 rounded-lg" />
        </div>
      </div>

      {/* 真实标签栏（如有） */}
      {cfg.tabs && cfg.tabs.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 border-b border-[var(--bbg-skel-card-border)] pb-2 text-xs">
          {cfg.tabs.map((tabLabel, idx) => (
            <span
              key={tabLabel}
              className={`inline-flex items-center gap-1.5 pb-0.5 font-medium ${
                idx === 0
                  ? 'text-neutral-900 dark:text-neutral-100'
                  : 'text-neutral-400 dark:text-neutral-500'
              }`}
            >
              <span>{tabLabel}</span>
              <DotSkeletonBox className="h-3.5 w-6 rounded-full" />
            </span>
          ))}
        </div>
      )}

      {/* 真实 KPI 指标标签卡片（如有） */}
      {cfg.kpis && cfg.kpis.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cfg.kpis.map((kpiLabel) => (
            <div
              key={kpiLabel}
              className="flex flex-col gap-2 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-3.5"
            >
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {kpiLabel}
              </div>
              <DotSkeletonBox className="h-7 w-20" />
              <DotSkeletonBox className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      )}

      {/* 主面板：带网格线六边形扫波 + 真实表头多列表格骨架 */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <DotSkeletonBox className="h-3.5 w-72 max-w-full" />
          <DotSkeletonBox className="h-7 w-24 rounded-md" />
        </div>

        <GridlinedDotWave className="h-28" />

        <MultiColumnTableSkeleton columns={columns} rows={5} />
      </div>
    </div>
  );
}

/**
 * 紧凑行内点阵加载器（用于工具栏、局部面板等小区域）
 */
export function DotMatrixInlineLoader({
  label = '加载中…',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  const CELLS = 12;
  const [step, setStep] = useState(4);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStep(6);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((prev) => (prev >= CELLS ? 2 : prev + 1));
    }, 70);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 ${className}`}
    >
      <span aria-hidden="true" className="bbg-dot-led text-[var(--bbg-skel-accent)]" />
      {label && <span className="font-mono text-[11px]">{label}</span>}
      <span
        aria-hidden="true"
        className="bbg-dot-bar bbg-dot-bar--sm w-20 text-[var(--bbg-skel-accent)]"
      >
        {Array.from({ length: CELLS }).map((_, idx) => (
          <i key={idx} className={idx < step ? 'is-on' : undefined} />
        ))}
      </span>
    </span>
  );
}

/**
 * 路由切换自动触发的六边形点阵揭示遮罩（供服务端 layout 直接挂载）
 */
export function RouteDotWipe() {
  const pathname = usePathname();
  const prevRef = useRef<string | null>(null);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    if (prevRef.current === null) {
      prevRef.current = pathname;
      setSeq(1);
      return;
    }
    if (prevRef.current !== pathname) {
      prevRef.current = pathname;
      setSeq((n) => n + 1);
    }
  }, [pathname]);

  return <DotWipeOverlay triggerKey={seq} />;
}
