'use client';

import { useEffect, useRef, useState } from 'react';

interface PerimeterPt {
  x: number;
  y: number;
  c: number;
  u: number;
}

type ThemeListener = () => void;
const themeListeners = new Set<ThemeListener>();
let sharedThemeObserver: MutationObserver | null = null;

function subscribeDarkTheme(listener: ThemeListener): () => void {
  themeListeners.add(listener);
  if (!sharedThemeObserver && typeof document !== 'undefined') {
    sharedThemeObserver = new MutationObserver(() => {
      for (const fn of themeListeners) fn();
    });
    sharedThemeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mantine-color-scheme'],
    });
  }
  return () => {
    themeListeners.delete(listener);
    if (themeListeners.size === 0 && sharedThemeObserver) {
      sharedThemeObserver.disconnect();
      sharedThemeObserver = null;
    }
  };
}

function buildPerimeterPoints(
  W: number,
  H: number,
  rawR: number,
  spacing: number
): PerimeterPt[] {
  const r = Math.max(0, Math.min(rawR, W / 2, H / 2));
  const segs: Array<{ len: number; at: (t: number) => [number, number, number] }> = [];
  const arc = (Math.PI * r) / 2;

  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len > 0) {
      segs.push({
        len,
        at: (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0],
      });
    }
  };

  const cornerMids: number[] = [];
  let cursor = 0;
  const pushLine = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    line(x0, y0, x1, y1);
    cursor += len;
  };
  const corner = (cx: number, cy: number, a0: number) => {
    if (arc > 0) {
      cornerMids.push(cursor + arc / 2);
      segs.push({
        len: arc,
        at: (t) => {
          const a = a0 + t * (Math.PI / 2);
          return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0];
        },
      });
      cursor += arc;
    } else {
      cornerMids.push(cursor);
    }
  };

  pushLine(r, 0, W - r, 0);
  corner(W - r, r, -Math.PI / 2);
  pushLine(W, r, W, H - r);
  corner(W - r, H - r, 0);
  pushLine(W - r, H, r, H);
  corner(r, H - r, Math.PI / 2);
  pushLine(0, H - r, 0, r);
  corner(r, r, Math.PI);

  const totalLen = segs.reduce((acc, s) => acc + s.len, 0);
  if (totalLen <= 0) return [];
  const n = Math.max(1, Math.round(totalLen / spacing));
  const pts: PerimeterPt[] = [];

  for (let k = 0; k < n; k += 1) {
    let d = (k * totalLen) / n;
    let i = 0;
    while (d > segs[i].len && i < segs.length - 1) {
      d -= segs[i].len;
      i += 1;
    }
    const [x, y] = segs[i].at(Math.min(1, d / segs[i].len));
    pts.push({ x, y, c: 0, u: k / n });
  }

  for (const midD of cornerMids) {
    const center = ((Math.round((midD / totalLen) * n) % n) + n) % n;
    for (let offset = -1; offset <= 1; offset += 1) {
      const idx = (center + offset + n) % n;
      pts[idx].c = 1;
    }
  }
  return pts;
}

export interface DotPerimeterOverlayProps {
  radius?: number;
  spacing?: number;
  active?: boolean;
  hoverOnly?: boolean;
  disabled?: boolean;
  glint?: boolean;
  tone?: 'default' | 'amber' | 'red';
  barSelector?: string;
}

function getPalette(dark: boolean, tone: 'default' | 'amber' | 'red') {
  if (tone === 'amber') {
    return dark
      ? { fg: '#fbbf24', side: '#6e4e18', line: '#4b3818', tick: '#a16207' }
      : { fg: '#d97706', side: '#e5b869', line: '#ebd09a', tick: '#b45309' };
  }
  if (tone === 'red') {
    return dark
      ? { fg: '#f87171', side: '#5c2323', line: '#451a1a', tick: '#b91c1c' }
      : { fg: '#dc2626', side: '#fca5a5', line: '#fecaca', tick: '#ef4444' };
  }
  return dark
    ? { fg: '#ececea', side: '#3d3d3b', line: '#2a2a28', tick: '#636360' }
    : { fg: '#171716', side: '#c8c6be', line: '#dedcd5', tick: '#8c8a82' };
}

export default function LingGoDotPerimeterOverlay({
  radius = 12,
  spacing = 5,
  active = false,
  hoverOnly = false,
  disabled = false,
  glint = true,
  tone = 'default',
  barSelector,
}: DotPerimeterOverlayProps) {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasMounted, setCanvasMounted] = useState<boolean>(
    () => !hoverOnly || (!disabled && active)
  );
  const activeRef = useRef(active);
  const disabledRef = useRef(disabled);
  const glintRef = useRef(glint);
  const initialHoverRef = useRef(false);
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    activeRef.current = active;
    disabledRef.current = disabled;
    glintRef.current = glint;
    if (!hoverOnly || (!disabled && active)) {
      setCanvasMounted(true);
    }
    kickRef.current?.();
  }, [active, disabled, glint, hoverOnly]);

  // hoverOnly 且未激活时：零 Canvas / 零 ResizeObserver 常驻，仅在首次 pointerenter 时懒挂载
  useEffect(() => {
    if (canvasMounted) return;
    const host = anchorRef.current?.parentElement;
    if (!host) return;

    const handleFirstEnter = () => {
      if (disabledRef.current) return;
      initialHoverRef.current = true;
      setCanvasMounted(true);
    };

    host.addEventListener('pointerenter', handleFirstEnter, { passive: true });
    return () => {
      host.removeEventListener('pointerenter', handleFirstEnter);
    };
  }, [canvasMounted]);

  useEffect(() => {
    if (!canvasMounted) return;
    const cv = canvasRef.current;
    const host = cv?.parentElement;
    if (!cv || !host) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const OUT = 3;
    const GLINT = 0.16;
    const LAP = 2600;

    let W = 0;
    let H = 0;
    let B = 0;
    let dpr = 1;
    let dotScale = 1;
    let pts: PerimeterPt[] = [];
    let cachedBasePath: Path2D | null = null;
    let cachedCornerPath: Path2D | null = null;
    let raf = 0;
    let hovered = initialHoverRef.current;
    initialHoverRef.current = false;
    let visible = !hoverOnly || (!disabledRef.current && (hovered || activeRef.current));
    let glintOn = glintRef.current && !disabledRef.current && (hovered || activeRef.current);
    let alpha = visible ? (hoverOnly && hovered ? 0.2 : 1) : 0;
    let glow = glintOn ? 1 : 0;
    let t0 = performance.now() - LAP * 0.94;
    let col = getPalette(
      document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark',
      tone
    );

    const draw = (t: number) => {
      raf = 0;
      if (!W || !H) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      alpha = hoverOnly
        ? alpha + ((visible ? 1 : 0) - alpha) * (reduced ? 1 : 0.16)
        : 1;
      glow += ((glintOn ? 1 : 0) - glow) * (reduced ? 1 : 0.12);
      const head = ((t - t0) / LAP) % 1;

      ctx.setTransform(dpr, 0, 0, dpr, OUT * dpr, OUT * dpr);
      ctx.clearRect(-OUT, -OUT, W + OUT * 2, H + OUT * 2);

      if (hoverOnly && !visible && alpha <= 0.02) {
        return;
      }

      ctx.globalAlpha = hoverOnly ? Math.min(1, alpha * 1.25) : 1;

      const activeGlint = glow > 0.02 && !reduced;
      if (!activeGlint && cachedBasePath && cachedCornerPath) {
        ctx.fillStyle = col.side;
        ctx.fill(cachedBasePath);
        ctx.fillStyle = col.fg;
        ctx.fill(cachedCornerPath);
      } else {
        const edgeR = 0.95 * dotScale;
        const cornerR = 1.3 * dotScale;
        const glintBoost = 0.7 * dotScale;

        if (cachedBasePath && cachedCornerPath) {
          ctx.fillStyle = col.side;
          ctx.fill(cachedBasePath);
          ctx.fillStyle = col.fg;
          ctx.fill(cachedCornerPath);

          const glintLit = new Path2D();
          let hasGlintDots = false;
          for (const p of pts) {
            const d = (head - p.u + 1) % 1;
            if (d < GLINT) {
              const k = (1 - d / GLINT) * glow;
              const r = (p.c ? cornerR : edgeR) + glintBoost * k;
              glintLit.moveTo(p.x + r, p.y);
              glintLit.arc(p.x, p.y, r, 0, Math.PI * 2);
              hasGlintDots = true;
            }
          }
          if (hasGlintDots) {
            ctx.fill(glintLit);
          }
        }
      }

      if (B > 0) {
        ctx.fillStyle = col.line;
        ctx.fillRect(0, B, W, 1);
        for (let x = 16, i = 0; x < W - 12; x += 8, i += 1) {
          ctx.fillStyle = i % 5 ? col.line : col.tick;
          ctx.fillRect(x, B + 1, 1, i % 5 ? 3 : 6);
        }
      }
      ctx.globalAlpha = 1;

      const needFade = hoverOnly && (visible ? alpha < 0.99 : alpha > 0.02);
      if (glintOn || glow > 0.02 || needFade) {
        raf = window.requestAnimationFrame(draw);
      }
    };

    const syncHostAttr = (show: boolean) => {
      if (show) {
        host.dataset.dotFrame = 'on';
      } else {
        delete host.dataset.dotFrame;
      }
    };

    const syncOn = () => {
      const isActive = !disabledRef.current && (hovered || activeRef.current);
      const nextVisible = !hoverOnly || isActive;
      const nextGlint = glintRef.current && isActive;
      syncHostAttr(nextVisible);
      if (nextVisible === visible && nextGlint === glintOn) return;
      visible = nextVisible;
      glintOn = nextGlint;
      if (glintOn && glow < 0.02) {
        t0 = performance.now() - LAP * 0.94;
      }
      if (!raf) raf = window.requestAnimationFrame(draw);
    };

    kickRef.current = () => {
      syncOn();
    };

    const measure = () => {
      W = host.offsetWidth;
      H = host.offsetHeight;
      if (!W || !H) return;
      const barEl = barSelector ? host.querySelector<HTMLElement>(barSelector) : null;
      B = barEl ? barEl.offsetHeight : 0;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.style.width = `${W + OUT * 2}px`;
      cv.style.height = `${H + OUT * 2}px`;
      cv.width = Math.round((W + OUT * 2) * dpr);
      cv.height = Math.round((H + OUT * 2) * dpr);
      const minDim = Math.min(W, H);
      dotScale = Math.max(0.7, Math.min(1, 0.7 + ((minDim - 28) / 36) * 0.3));
      const effectiveSpacing = minDim < 48 ? Math.max(3.5, spacing * 0.8) : spacing;
      pts = buildPerimeterPoints(W, H, radius, effectiveSpacing);

      const basePath = new Path2D();
      const cornerPath = new Path2D();
      const edgeR = 0.95 * dotScale;
      const cornerR = 1.3 * dotScale;
      for (const p of pts) {
        if (p.c) {
          cornerPath.moveTo(p.x + cornerR, p.y);
          cornerPath.arc(p.x, p.y, cornerR, 0, Math.PI * 2);
        } else {
          basePath.moveTo(p.x + edgeR, p.y);
          basePath.arc(p.x, p.y, edgeR, 0, Math.PI * 2);
        }
      }
      cachedBasePath = basePath;
      cachedCornerPath = cornerPath;

      col = getPalette(
        document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark',
        tone
      );
      draw(performance.now());
    };

    const onEnter = () => {
      hovered = true;
      syncOn();
    };
    const onLeave = () => {
      hovered = false;
      syncOn();
    };

    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointerleave', onLeave);

    const ro = new ResizeObserver(measure);
    ro.observe(host);

    const unsubscribeTheme = subscribeDarkTheme(() => {
      col = getPalette(
        document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark',
        tone
      );
      if (!raf) draw(performance.now());
    });

    syncHostAttr(visible);
    measure();

    return () => {
      kickRef.current = null;
      delete host.dataset.dotFrame;
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
      ro.disconnect();
      unsubscribeTheme();
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [canvasMounted, radius, spacing, hoverOnly, tone, barSelector]);

  if (!canvasMounted) {
    return <span ref={anchorRef} aria-hidden="true" className="hidden" />;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute -left-[3px] -top-[3px] z-[2]"
    />
  );
}
