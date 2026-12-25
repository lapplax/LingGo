'use client';

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  DOT_TRANSITION_MS,
  DOT_WIPE_EVENT,
  LingGoDotWipeOverlay,
  triggerDotWipe,
} from './LingGoDotWipeOverlay';

const REVEAL_MS = 220;

const DEFAULT_SURFACE_SELECTORS = [
  '.glass-card',
  '[data-slot="card"]',
  '.linggo-empty-slot',
  '.bbg-tj-empty-slot',
  '.mantine-Card-root',
  '.mantine-Paper-root',
  '[data-skeleton="surface"]',
];

const DEFAULT_WAVE_SELECTORS = [
  '.echarts-for-react',
  '.recharts-wrapper',
  '[data-skeleton="wave"]',
];

function isDarkThemeActive(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  return (
    el.classList.contains('dark') ||
    el.getAttribute('data-mantine-color-scheme') === 'dark'
  );
}

interface DotTransitionContextValue {
  /** 是否正处于切页点阵扫光与动态骨架屏过渡窗口 */
  isTransitioning: boolean;
  /** 是否由外层 LingGoDotTransitionShell 托管 */
  hasProvider: boolean;
}

const DotTransitionContext = createContext<DotTransitionContextValue>({
  isTransitioning: false,
  hasProvider: false,
});

export function DotTransitionProvider({
  isTransitioning,
  children,
}: {
  isTransitioning: boolean;
  children: ReactNode;
}) {
  return (
    <DotTransitionContext.Provider value={{ isTransitioning, hasProvider: true }}>
      {children}
    </DotTransitionContext.Provider>
  );
}

export function useDotTransition(): DotTransitionContextValue {
  return useContext(DotTransitionContext);
}

/**
 * 协调页面本地数据加载态与全局切页点阵过渡（React StrictMode 安全）
 */
export function useDotMatrixLoadingState(
  rawLoading: boolean,
  minInitialMs = DOT_TRANSITION_MS,
  triggerWipe = true
): boolean {
  const { isTransitioning, hasProvider } = useContext(DotTransitionContext);
  const [holdLoading, setHoldLoading] = useState(rawLoading);
  const triggeredWipeRef = useRef(false);

  useEffect(() => {
    if (!rawLoading) return;
    if (triggerWipe && !hasProvider && !triggeredWipeRef.current) {
      triggeredWipeRef.current = true;
      triggerDotWipe();
    }
    setHoldLoading(true);
  }, [rawLoading, triggerWipe, hasProvider]);

  useEffect(() => {
    if (!holdLoading) return;
    const timer = window.setTimeout(() => {
      setHoldLoading(false);
    }, minInitialMs);
    return () => window.clearTimeout(timer);
  }, [holdLoading, minInitialMs]);

  return rawLoading || holdLoading || isTransitioning;
}

/**
 * 六边形点阵波浪动态画布：
 * 用于图表或大型视觉区块的动态骨架占位，自动兼容 Tailwind .dark 与 Mantine color-scheme。
 */
export function HexDotWaveCanvas({
  height = 180,
  className = '',
}: {
  height?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let isDark = isDarkThemeActive();
    const observer = new MutationObserver(() => {
      isDark = isDarkThemeActive();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-mantine-color-scheme'],
    });

    const STEP = 14;
    const rowH = STEP * 0.866;
    const PERIOD = 1450;
    let raf = 0;
    let W = 0;
    let H = 0;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(1, Math.round(rect.width));
      H = Math.max(1, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = (now: number) => {
      ctx.clearRect(0, 0, W, H);
      const phase = reducedMotion ? 0.35 : (now % PERIOD) / PERIOD;
      const baseColor = isDark ? 'rgba(236, 236, 234, 0.14)' : 'rgba(23, 23, 22, 0.14)';
      const litRgb = isDark ? '245, 245, 243' : '23, 23, 22';

      const basePath = new Path2D();
      for (let y = STEP / 2, row = 0; y < H; y += rowH, row++) {
        for (let x = row % 2 ? STEP / 2 : 0; x < W; x += STEP) {
          const diag = (x / Math.max(1, W) + y / Math.max(1, H)) * 0.5;
          let dist = Math.abs(diag - phase);
          if (dist > 0.5) dist = 1 - dist;
          const wave = Math.max(0, 1 - dist / 0.22);
          const pulse = wave * wave * (3 - 2 * wave);

          if (pulse > 0.08) {
            const r = 1.0 + pulse * 2.15;
            ctx.fillStyle = `rgba(${litRgb}, ${(0.18 + pulse * 0.54).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          } else {
            basePath.moveTo(x + 0.95, y);
            basePath.arc(x, y, 0.95, 0, Math.PI * 2);
          }
        }
      }
      ctx.fillStyle = baseColor;
      ctx.fill(basePath);

      if (!reducedMotion) {
        raf = requestAnimationFrame(draw);
      }
    };

    raf = requestAnimationFrame(draw);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full ${className}`}
      style={{ height }}
    />
  );
}

/** 点阵扫光骨架块（.linggo-dot-slot + .linggo-skeleton-shimmer） */
export function DotSkeletonBox({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      className={`linggo-dot-slot linggo-skeleton-shimmer rounded-md ${className}`}
      style={style}
    />
  );
}

/** 右下角浮动点阵同步胶囊（24 格动态步进条 + 3×3 闪烁 LED + 计数器） */
export function FloatingDotSyncPill({
  label = 'SYNC',
  bottomOffset = 16,
}: {
  label?: string;
  bottomOffset?: number;
}) {
  const TOTAL = 24;
  const [lit, setLit] = useState(4);

  useEffect(() => {
    const id = window.setInterval(() => {
      setLit((prev) => (prev >= TOTAL ? 1 : prev + 1));
    }, 65);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        bottom: bottomOffset,
        background: 'var(--linggo-skel-card-bg)',
        borderColor: 'var(--linggo-skel-card-border)',
      }}
      className="pointer-events-none fixed right-4 z-[450] flex items-center gap-2.5 rounded-full border px-3 py-1.5 shadow-sm backdrop-blur-md"
    >
      <span className="linggo-dot-led" aria-hidden="true" />
      <span className="font-mono text-[10px] font-semibold tracking-wider">
        {label}
      </span>
      <div className="linggo-dot-bar" aria-hidden="true">
        {Array.from({ length: TOTAL }).map((_, i) => (
          <span
            key={i}
            className={`linggo-dot-bar__cell ${i < lit ? 'is-lit' : ''}`}
          />
        ))}
      </div>
      <span className="font-mono text-[10px] tabular-nums opacity-65">
        {String(lit).padStart(2, '0')}/{TOTAL}
      </span>
    </div>
  );
}

/** 行内紧凑型 12 格点阵加载条 */
export function DotMatrixInlineLoader({ label }: { label?: string }) {
  const TOTAL = 12;
  const [lit, setLit] = useState(3);

  useEffect(() => {
    const id = window.setInterval(() => {
      setLit((prev) => (prev >= TOTAL ? 1 : prev + 1));
    }, 70);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="inline-flex items-center gap-2" role="status">
      <span className="linggo-dot-led" aria-hidden="true" />
      <div className="linggo-dot-bar linggo-dot-bar--sm" aria-hidden="true">
        {Array.from({ length: TOTAL }).map((_, i) => (
          <span
            key={i}
            className={`linggo-dot-bar__cell ${i < lit ? 'is-lit' : ''}`}
          />
        ))}
      </div>
      {label && (
        <span className="font-mono text-[11px] opacity-65">{label}</span>
      )}
    </div>
  );
}

/* ============================================================
   DOM 驱动动态点阵骨架屏引擎（框架无关，自动扫描任意页面元素 1:1 映射）
   ============================================================ */

type SkeletonNodeKind = 'surface' | 'wave' | 'ruler' | 'leader' | 'led' | 'box' | 'text';

interface SkeletonNode {
  id: string;
  kind: SkeletonNodeKind;
  top: number;
  left: number;
  width: number;
  height: number;
  radius: string;
}

function matchesAny(el: Element, selectors: string[]): boolean {
  for (let i = 0; i < selectors.length; i++) {
    try {
      if (el.matches(selectors[i])) return true;
    } catch {
      // ignore invalid selector
    }
  }
  return false;
}

function scanVisibleSkeletonNodes(
  root: HTMLElement,
  minTop: number,
  maxBottom: number,
  surfaceSelectors: string[],
  waveSelectors: string[]
): SkeletonNode[] {
  const vw = window.innerWidth;
  const nodes: SkeletonNode[] = [];
  let idx = 0;

  const isInViewport = (r: DOMRect) =>
    r.width >= 4 &&
    r.height >= 4 &&
    r.bottom > minTop &&
    r.top < maxBottom &&
    r.right > 0 &&
    r.left < vw;

  const walk = (el: Element) => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
    if (el.getAttribute('data-skeleton-ignore') === 'true') return;

    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript') return;
    if (tag === 'canvas' && el.getAttribute('aria-hidden') === 'true') return;

    const style = getComputedStyle(el);
    if (style.display === 'none' || style.opacity === '0') return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    if (rect.bottom <= minTop || rect.top >= maxBottom) return;

    const cls = typeof el.className === 'string' ? el.className : '';
    const radius = style.borderRadius || '6px';

    // 1. 图表或波浪舞台 -> 六边形点阵波浪画布
    if (matchesAny(el, waveSelectors)) {
      if (isInViewport(rect)) {
        nodes.push({
          id: `w-${idx++}`,
          kind: 'wave',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: Math.min(rect.height, maxBottom - rect.top),
          radius: radius === '0px' ? '10px' : radius,
        });
      }
      return;
    }

    // 2. 刻度尺分割线
    if (cls.includes('linggo-ruler') || cls.includes('bbg-tj-ruler')) {
      if (isInViewport(rect)) {
        nodes.push({
          id: `r-${idx++}`,
          kind: 'ruler',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          radius: '0px',
        });
      }
      return;
    }

    // 3. 点状引导线
    if (cls.includes('linggo-leader') || cls.includes('bbg-tj-leader')) {
      if (isInViewport(rect)) {
        nodes.push({
          id: `ld-${idx++}`,
          kind: 'leader',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          radius: '0px',
        });
      }
      return;
    }

    // 4. 状态 LED
    if (cls.includes('linggo-led') || cls.includes('bbg-tj-led')) {
      if (isInViewport(rect)) {
        nodes.push({
          id: `led-${idx++}`,
          kind: 'led',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          radius: '2px',
        });
      }
      return;
    }

    // 5. 输入框、开关、普通按钮
    const isInputControl =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      cls.includes('glass-input') ||
      cls.includes('mantine-Input-input') ||
      el.getAttribute('role') === 'switch';
    const isAtomicButton =
      tag === 'button' &&
      !(rect.width > vw * 0.62 && el.children.length >= 2);

    if (isInputControl || isAtomicButton) {
      if (isInViewport(rect) && rect.height <= 96) {
        nodes.push({
          id: `c-${idx++}`,
          kind: 'box',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          radius: radius === '0px' ? '10px' : radius,
        });
        return;
      }
    }

    // 6. 卡片/空槽表面容器：先画哑光底框，再继续深入扫描内部元素
    if (matchesAny(el, surfaceSelectors) && isInViewport(rect)) {
      nodes.push({
        id: `s-${idx++}`,
        kind: 'surface',
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        radius: radius === '0px' ? '12px' : radius,
      });
    }

    // 7. 独立图标 / 进度条 / 头像徽章
    if (tag === 'svg' && isInViewport(rect)) {
      if (rect.width >= 12 && rect.height >= 12 && rect.width <= 64 && rect.height <= 64) {
        nodes.push({
          id: `ic-${idx++}`,
          kind: 'box',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          radius: '6px',
        });
      }
      return;
    }

    const isProgressTrack =
      cls.includes('overflow-hidden') &&
      cls.includes('rounded-full') &&
      rect.height <= 12 &&
      rect.width >= 48;
    if (isProgressTrack && isInViewport(rect)) {
      nodes.push({
        id: `pr-${idx++}`,
        kind: 'box',
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: Math.max(6, rect.height),
        radius: '9999px',
      });
      return;
    }

    const isAvatarBadge =
      el.children.length === 0 &&
      rect.width >= 20 &&
      rect.width <= 48 &&
      rect.height >= 20 &&
      rect.height <= 48 &&
      Math.abs(rect.width - rect.height) <= 4 &&
      (radius.includes('9999') || radius.includes('50%') || parseFloat(radius) >= 8);
    if (isAvatarBadge && isInViewport(rect)) {
      nodes.push({
        id: `av-${idx++}`,
        kind: 'box',
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        radius,
      });
      return;
    }

    // 8. 直接文本节点：用 Range 精确测量真实文字宽高
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent?.trim();
        if (!text) continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        const textRect = range.getBoundingClientRect();
        if (isInViewport(textRect) && textRect.width >= 6 && textRect.height >= 8) {
          const clampedH = Math.min(textRect.height, 44);
          nodes.push({
            id: `t-${idx++}`,
            kind: 'text',
            top: textRect.top + (textRect.height - clampedH) / 2,
            left: textRect.left,
            width: Math.max(16, textRect.width),
            height: Math.max(10, clampedH * 0.84),
            radius: clampedH >= 28 ? '8px' : '5px',
          });
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child as Element);
      }
    }
  };

  walk(root);
  return nodes;
}

export interface LingGoDynamicSkeletonOverlayProps {
  /** 要扫描的页面容器 Ref */
  rootRef: RefObject<HTMLElement | null>;
  /** 是否激活显示动态骨架屏 */
  active: boolean;
  /** 右下角同步胶囊标签 */
  syncLabel?: string;
  /** 是否显示右下角同步胶囊 */
  showSyncPill?: boolean;
  /** 顶部避让导航栏选择器（如后台顶栏） */
  excludeTopSelector?: string;
  /** 底部避让导航栏选择器（默认 [data-skeleton-nav="true"]） */
  bottomNavSelector?: string;
  /** 额外的卡片表面选择器 */
  surfaceSelectors?: string[];
  /** 额外的波浪图表舞台选择器 */
  waveSelectors?: string[];
}

/**
 * 动态 DOM 点阵骨架屏覆盖层：
 * 实时读取当前页面的真实 DOM 元素位置与尺寸，自动生成 1:1 点阵骨架，
 * 并通过 MutationObserver 监听异步数据返回实时变形。
 */
export function LingGoDynamicSkeletonOverlay({
  rootRef,
  active,
  syncLabel = 'SYNC',
  showSyncPill = true,
  excludeTopSelector,
  bottomNavSelector = '[data-skeleton-nav="true"]',
  surfaceSelectors = DEFAULT_SURFACE_SELECTORS,
  waveSelectors = DEFAULT_WAVE_SELECTORS,
}: LingGoDynamicSkeletonOverlayProps) {
  const [nodes, setNodes] = useState<SkeletonNode[]>([]);
  const [topClip, setTopClip] = useState(0);
  const [bottomClip, setBottomClip] = useState(0);

  useLayoutEffect(() => {
    if (!active) {
      setNodes([]);
      return;
    }
    const root = rootRef.current;
    if (!root) return;

    let rafId = 0;
    const measure = () => {
      const topEl = excludeTopSelector
        ? document.querySelector<HTMLElement>(excludeTopSelector)
        : null;
      const minTop = topEl ? Math.max(0, Math.ceil(topEl.getBoundingClientRect().bottom)) : 0;

      const bottomEl = bottomNavSelector
        ? document.querySelector<HTMLElement>(bottomNavSelector)
        : null;
      const maxBottom = bottomEl
        ? Math.min(window.innerHeight, Math.floor(bottomEl.getBoundingClientRect().top))
        : window.innerHeight;

      setTopClip(minTop);
      setBottomClip(Math.max(0, window.innerHeight - maxBottom));
      setNodes(scanVisibleSkeletonNodes(root, minTop, maxBottom, surfaceSelectors, waveSelectors));
    };

    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measure);
    };

    measure();
    const mo = new MutationObserver(scheduleMeasure);
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', scheduleMeasure);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      mo.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [active, rootRef, excludeTopSelector, bottomNavSelector, surfaceSelectors, waveSelectors]);

  if (!active) return null;

  const surfaces = nodes.filter((n) => n.kind === 'surface');
  const details = nodes.filter((n) => n.kind !== 'surface');

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 z-[420] overflow-hidden"
        style={{ top: topClip, bottom: bottomClip }}
      >
        {surfaces.map((n) => (
          <div
            key={n.id}
            style={{
              position: 'fixed',
              top: n.top,
              left: n.left,
              width: n.width,
              height: n.height,
              borderRadius: n.radius,
              background: 'var(--linggo-skel-card-bg)',
              border: '1px solid var(--linggo-skel-card-border)',
            }}
          />
        ))}

        {details.map((n) => {
          if (n.kind === 'wave') {
            return (
              <div
                key={n.id}
                className="overflow-hidden"
                style={{
                  position: 'fixed',
                  top: n.top,
                  left: n.left,
                  width: n.width,
                  height: n.height,
                  borderRadius: n.radius,
                }}
              >
                <HexDotWaveCanvas height={Math.max(80, Math.round(n.height))} />
              </div>
            );
          }
          if (n.kind === 'ruler') {
            return (
              <div
                key={n.id}
                className="bbg-tj-ruler linggo-ruler opacity-70"
                style={{
                  position: 'fixed',
                  top: n.top,
                  left: n.left,
                  width: n.width,
                  height: n.height,
                }}
              />
            );
          }
          if (n.kind === 'leader') {
            return (
              <div
                key={n.id}
                className="bbg-tj-leader linggo-leader opacity-50"
                style={{
                  position: 'fixed',
                  top: n.top,
                  left: n.left,
                  width: n.width,
                  height: n.height,
                }}
              />
            );
          }
          if (n.kind === 'led') {
            return (
              <span
                key={n.id}
                className="linggo-dot-led"
                style={{
                  position: 'fixed',
                  top: n.top,
                  left: n.left,
                }}
              />
            );
          }
          return (
            <DotSkeletonBox
              key={n.id}
              style={{
                position: 'fixed',
                top: n.top,
                left: n.left,
                width: n.width,
                height: n.height,
                borderRadius: n.radius,
              }}
            />
          );
        })}
      </div>

      {showSyncPill && (
        <FloatingDotSyncPill
          label={syncLabel}
          bottomOffset={bottomClip > 0 ? bottomClip + 16 : 16}
        />
      )}
    </>
  );
}

export interface LingGoDotTransitionShellProps {
  /** 切页标识（如 pathname 或 `${pathname}#${activeTab}`），变化时自动触发扫光 + 动态骨架 */
  transitionKey: string;
  /** 过渡时长（ms），默认 600 与六边形点阵扫光同步 */
  durationMs?: number;
  /** 首次挂载时是否自动播放一次过渡动画（默认 true；静态页刷新直达子页面时可设为 false 避免闪烁） */
  animateOnMount?: boolean;
  /** 右下角同步胶囊标签 */
  syncLabel?: string;
  /** 是否显示右下角同步胶囊 */
  showSyncPill?: boolean;
  /** 是否启用六边形点阵切页扫光（默认 true） */
  enableWipe?: boolean;
  /** 手动触发扫光的自定义事件名（默认 DOT_WIPE_EVENT） */
  wipeEventName?: string;
  /** 顶部避让导航栏选择器 */
  excludeTopSelector?: string;
  /** 底部避让导航栏选择器 */
  bottomNavSelector?: string;
  /** 自定义卡片表面选择器 */
  surfaceSelectors?: string[];
  /** 自定义图表波浪选择器 */
  waveSelectors?: string[];
  children: ReactNode;
}

/**
 * 框架无关的点阵切页 + 动态骨架屏协同容器：
 * 适用于 Next.js / React Router / Vite / Mantine 等任意 React 宿主。
 */
export function LingGoDotTransitionShell({
  transitionKey,
  durationMs = DOT_TRANSITION_MS,
  animateOnMount = true,
  syncLabel = 'SYNC',
  showSyncPill = true,
  enableWipe = true,
  wipeEventName = DOT_WIPE_EVENT,
  excludeTopSelector,
  bottomNavSelector = '[data-skeleton-nav="true"]',
  surfaceSelectors,
  waveSelectors,
  children,
}: LingGoDotTransitionShellProps) {
  const prevKeyRef = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [seq, setSeq] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'active' | 'reveal'>('idle');

  useEffect(() => {
    if (prevKeyRef.current === null) {
      prevKeyRef.current = transitionKey;
      if (animateOnMount) {
        setSeq(1);
      }
      return;
    }
    if (prevKeyRef.current !== transitionKey) {
      prevKeyRef.current = transitionKey;
      setSeq((n) => n + 1);
    }
  }, [transitionKey, animateOnMount]);

  useEffect(() => {
    const onManual = () => setSeq((n) => n + 1);
    window.addEventListener(wipeEventName, onManual);
    return () => window.removeEventListener(wipeEventName, onManual);
  }, [wipeEventName]);

  useEffect(() => {
    if (seq <= 0) return;
    setPhase('active');
    const finishTimer = window.setTimeout(() => {
      setPhase('reveal');
    }, durationMs);
    const idleTimer = window.setTimeout(() => {
      setPhase('idle');
    }, durationMs + REVEAL_MS);
    return () => {
      window.clearTimeout(finishTimer);
      window.clearTimeout(idleTimer);
    };
  }, [seq, durationMs]);

  const isTransitioning = phase === 'active';

  return (
    <DotTransitionProvider isTransitioning={isTransitioning}>
      <div
        data-dot-skeleton={phase === 'idle' ? undefined : phase}
        className="min-h-dvh"
      >
        <div ref={rootRef} data-skeleton-root="true" className="min-h-dvh">
          {children}
        </div>
        <LingGoDynamicSkeletonOverlay
          rootRef={rootRef}
          active={isTransitioning}
          syncLabel={syncLabel}
          showSyncPill={showSyncPill}
          excludeTopSelector={excludeTopSelector}
          bottomNavSelector={bottomNavSelector}
          surfaceSelectors={surfaceSelectors}
          waveSelectors={waveSelectors}
        />
        {enableWipe && (
          <LingGoDotWipeOverlay
            triggerKey={seq}
            excludeTopSelector={excludeTopSelector}
          />
        )}
      </div>
    </DotTransitionProvider>
  );
}

export default LingGoDotTransitionShell;
