"use client";

import React, { useEffect, useState } from "react";
import { ActionIcon, Box, Button, Card, Group, Modal, Text, Tooltip } from "@mantine/core";
import { Maximize2, Radio, Smartphone } from "lucide-react";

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
 * 通用真机/画面实时直播视口卡片（沉淀自 game-test + game-test-sg）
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

  const handleToggleLive = () => {
    const next = !liveOn;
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

  const toggleLabel = !liveOn
    ? "开启直播"
    : phase === "fallback"
      ? "停用直播"
      : "切回截图";

  return (
    <>
      <Card withBorder padding="md" radius="md">
        <Group justify="space-between" mb="sm" wrap="wrap" gap="xs">
          <Group gap="xs" wrap="nowrap">
            <Smartphone className="h-4 w-4 text-neutral-500" />
            <Text fw={600} size="sm">
              {title}
            </Text>
            {badgeEl}
          </Group>

          <Group gap="xs" wrap="wrap">
            <Button
              size="xs"
              variant={liveOn ? "light" : "default"}
              color={liveOn ? "teal" : undefined}
              leftSection={<Radio className="h-3.5 w-3.5" />}
              onClick={handleToggleLive}
            >
              {toggleLabel}
            </Button>
            {headerActions}
            <Tooltip label="放大预览画面">
              <ActionIcon
                size="md"
                variant="default"
                aria-label="放大预览画面"
                onClick={() => setLightboxOpen(true)}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>

        {/* 16:9 固定比例黑底视口 + 静态底图防闪烁 */}
        <Box
          className="relative aspect-video w-full overflow-hidden rounded-lg border border-slate-200/90 bg-black dark:border-[#2e2e2b]"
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
        </Box>

        {/* 对齐 game-test shot-caption 的底部信息与控制栏 */}
        {(captionLeft || captionRight) && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/85 bg-slate-50/90 px-3 py-2 dark:border-[#2e2e2b] dark:bg-[#222220]">
            <div className="min-w-0 flex-1 text-xs text-neutral-600 dark:text-neutral-300">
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
      </Card>

      <Modal
        opened={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        title={
          <Group gap="xs">
            <Text fw={600} size="sm">
              {title}
            </Text>
            {badgeEl}
          </Group>
        }
        size="xl"
        centered
      >
        <div className="overflow-hidden rounded-lg border border-slate-200/85 bg-black dark:border-[#2e2e2b]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={activeSrc}
            alt={title}
            className="block max-h-[78vh] w-full object-contain"
          />
        </div>
      </Modal>
    </>
  );
}
