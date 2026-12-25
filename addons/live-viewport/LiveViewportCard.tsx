"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Smartphone, X } from "lucide-react";

export interface LiveViewportPoint {
  x: number;
  y: number;
}

export interface LiveViewportCardProps {
  title?: string;
  /** MJPEG 直播流地址，例如 /api/device/stream?serial=emulator-5554 */
  streamUrl: string;
  /** 静态最新帧地址（也用作直播重连防闪烁底图），例如 /api/device/frame?t=1 */
  snapshotUrl: string;
  /** 逻辑分辨率（用于点击拾取坐标换算），默认 1920×1080 */
  logicalWidth?: number;
  logicalHeight?: number;
  /** 本地持久化开关偏好的 localStorage key */
  storageKey?: string;
  /** 外部受控选点，用于在画面上绘制轻量化十字准星 */
  pickedCoord?: LiveViewportPoint | null;
  onPickCoord?: (pt: LiveViewportPoint) => void;
  /** 标题栏右侧额外按钮（如实时截屏、高危拦截） */
  headerActions?: React.ReactNode;
  /** 画面下方说明条左侧文案 */
  captionLeft?: React.ReactNode;
  /** 画面下方说明条右侧控件 */
  captionRight?: React.ReactNode;
  /** 底部额外提示（如 Alert） */
  footer?: React.ReactNode;
}

type StreamPhase = "connecting" | "live" | "fallback" | "manual";

/**
 * 通用真机/画面实时直播视口卡片（零 UI 框架依赖，沉淀自 game-test + game-test-sg）
 * - 呼吸绿点 LIVE / 连接直播中 / 截图模式 低饱和胶囊状态标
 * - 16:9 黑底容器 + 静态底图防闪烁，断流自动降级到静态截图
 * - 单按钮切换直播/截图并记住 localStorage 偏好，内置大图 Lightbox 预览
 * - 支持点击画面精确拾取逻辑坐标并显示准星标记
 */
export default function LiveViewportCard({
  title = "实时画面预览",
  streamUrl,
  snapshotUrl,
  logicalWidth = 1920,
  logicalHeight = 1080,
  storageKey = "linggo_live_viewport_on_v1",
  pickedCoord,
  onPickCoord,
  headerActions,
  captionLeft,
  captionRight,
  footer,
}: LiveViewportCardProps) {
  const [liveOn, setLiveOn] = useState(true);
  const [phase, setPhase] = useState<StreamPhase>("connecting");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === "0") {
        setLiveOn(false);
        setPhase("manual");
      }
    } catch {
      // ignore storage error
    }
  }, [storageKey]);

  useEffect(() => {
    if (!liveOn) {
      setPhase("manual");
      return;
    }
    setPhase("connecting");
  }, [liveOn, streamUrl]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen]);

  const handleModeChange = (val: "live" | "static") => {
    const next = val === "live";
    setLiveOn(next);
    setPhase(next ? "connecting" : "manual");
    try {
      window.localStorage.setItem(storageKey, next ? "1" : "0");
    } catch {
      // ignore storage error
    }
  };

  const handleImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!onPickCoord) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const rx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ry = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    onPickCoord({
      x: Math.round(rx * logicalWidth),
      y: Math.round(ry * logicalHeight),
    });
  };

  const showStream = liveOn && phase !== "fallback";
  const activeSrc = showStream ? streamUrl : snapshotUrl;

  const badgeEl =
    phase === "live" ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
        LIVE
      </span>
    ) : phase === "connecting" ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-400/30 bg-neutral-500/10 px-2 py-0.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-400" />
        连接直播中
      </span>
    ) : phase === "fallback" ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
        已降级截图
      </span>
    ) : (
      <span className="inline-flex items-center rounded-full border border-neutral-400/30 bg-neutral-500/10 px-2 py-0.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
        截图模式
      </span>
    );

  return (
    <>
      <div className="rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-elevated,#ffffff)] p-4 text-[var(--bbg-text,#171716)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-nowrap items-center gap-2">
            <Smartphone className="h-4 w-4 text-neutral-500" />
            <span className="text-sm font-semibold">{title}</span>
            {badgeEl}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="radiogroup"
              aria-label="画面模式"
              className="inline-flex items-center rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-subtle,#f6f6f4)] p-0.5"
            >
              {(
                [
                  { label: "直播", value: "live" },
                  { label: "静态", value: "static" },
                ] as const
              ).map((opt) => {
                const active = (liveOn ? "live" : "static") === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleModeChange(opt.value)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-all ${
                      active
                        ? "bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] shadow-xs"
                        : "text-[var(--bbg-text-muted,#73736e)] hover:text-[var(--bbg-text,#171716)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {headerActions}
            <button
              type="button"
              title="放大预览画面"
              aria-label="放大预览画面"
              onClick={() => setLightboxOpen(true)}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] transition-colors hover:bg-[var(--bbg-surface-subtle,#f6f6f4)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 16:9 固定比例自适应主题底色视口 + 静态底图防闪烁 */}
        <div
          className="relative aspect-video w-full overflow-hidden rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-subtle,#f6f6f4)]"
          style={{
            backgroundImage: `url("${snapshotUrl}")`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={showStream ? `stream-${streamUrl}` : `snap-${snapshotUrl}`}
            src={activeSrc}
            alt={title}
            onClick={handleImageClick}
            onLoad={() => {
              if (showStream) setPhase("live");
            }}
            onError={() => {
              if (showStream) setPhase("fallback");
            }}
            className="block h-full w-full object-cover"
            style={{ cursor: onPickCoord ? "crosshair" : "default" }}
          />

          {/* 选中坐标时的轻量十字准星标点 */}
          {pickedCoord && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${(pickedCoord.x / logicalWidth) * 100}%`,
                top: `${(pickedCoord.y / logicalHeight) * 100}%`,
              }}
            >
              <span className="block h-5 w-5 rounded-full border-2 border-emerald-400 bg-emerald-500/20 shadow-[0_0_0_2px_rgba(0,0,0,0.45)]" />
              <span className="absolute left-1/2 top-1/2 block h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400" />
            </div>
          )}
        </div>

        {/* 对齐 game-test shot-caption 的底部信息与控制栏 */}
        {(captionLeft || captionRight) && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-subtle,#f6f6f4)] px-3 py-2 text-xs text-[var(--bbg-text-muted,#73736e)]">
            <div className="min-w-0 flex-1">
              {phase === "fallback" ? (
                <span>直播暂不可用，已自动切到最新静态截图。{captionLeft}</span>
              ) : (
                captionLeft
              )}
            </div>
            {captionRight && <div className="flex flex-wrap items-center gap-2.5">{captionRight}</div>}
          </div>
        )}

        {footer}
      </div>

      {mounted &&
        lightboxOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[500] flex items-center justify-center p-4"
          >
            <div
              onClick={() => setLightboxOpen(false)}
              className="fixed inset-0 bg-[var(--bbg-overlay,rgba(0,0,0,0.55))] backdrop-blur-[3px]"
            />
            <div className="relative z-10 w-full max-w-5xl overflow-hidden rounded-xl border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-elevated,#ffffff)] text-[var(--bbg-text,#171716)] shadow-[var(--bbg-shadow-lg)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--bbg-border,#e5e5e2)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{title}</span>
                  {badgeEl}
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="关闭大图预览"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--bbg-text-muted,#73736e)] transition-colors hover:bg-[var(--bbg-surface-hover,rgba(23,23,22,0.06))] hover:text-[var(--bbg-text,#171716)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="p-4">
                <div className="overflow-hidden rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-subtle,#f6f6f4)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeSrc}
                    alt={title}
                    className="block max-h-[78vh] w-full object-contain"
                  />
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
