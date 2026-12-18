'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { Moon, Sun } from 'lucide-react';

interface AdminThemeToggleProps {
  /** 侧边栏等宽容器内可铺满，顶栏则显示标准紧凑胶囊滑块开关 */
  fullWidth?: boolean;
}

/**
 * 后台全局复用的浅/深色主题滑块切换开关：
 * - 顶栏：通用圆角胶囊滑块开关（点击直接切换亮/暗，圆形滑块平滑滑动）
 * - 侧边栏（fullWidth）：等宽圆角胶囊双端滑动切换
 * - 静态位置由 CSS :root[data-mantine-color-scheme] 控制（首帧零闪白）；
 * - 切换滑动由 Web Animations API 驱动，不受 Mantine 切主题时临时禁用 CSS transition 的影响，
 *   实现「整页瞬间利落切换 + 仅滑块丝滑滑动」的原生手感。
 */
export default function AdminThemeToggle({ fullWidth = false }: AdminThemeToggleProps) {
  const { setColorScheme } = useMantineColorScheme();
  const computedScheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const [mounted, setMounted] = useState(false);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const prevSchemeRef = useRef<'light' | 'dark' | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.setAttribute('data-bbg-scheme', computedScheme);
  }, [computedScheme, mounted]);

  useEffect(() => {
    if (!mounted) return;
    const prev = prevSchemeRef.current;
    prevSchemeRef.current = computedScheme;
    if (!prev || prev === computedScheme) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const thumb = thumbRef.current;
    if (!thumb || typeof thumb.animate !== 'function') return;

    const darkTransform = fullWidth ? 'translateX(calc(100% + 4px))' : 'translateX(24px)';
    const fromTransform = prev === 'dark' ? darkTransform : 'translateX(0px)';
    const toTransform = computedScheme === 'dark' ? darkTransform : 'translateX(0px)';

    thumb.getAnimations().forEach((anim) => anim.cancel());
    thumb.animate(
      [{ transform: fromTransform }, { transform: toTransform }],
      {
        duration: 360,
        easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
      }
    );
  }, [computedScheme, mounted, fullWidth]);

  const isDark = mounted && computedScheme === 'dark';

  if (fullWidth) {
    return (
      <div
        className="bbg-theme-track relative grid w-full grid-cols-2 gap-1 rounded-full p-1"
        role="group"
        aria-label="主题模式切换"
      >
        <span ref={thumbRef} className="bbg-theme-thumb rounded-full" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setColorScheme('light')}
          title="浅色模式"
          aria-label="浅色模式"
          className="bbg-theme-btn bbg-theme-btn-light relative z-[1] flex cursor-pointer items-center justify-center rounded-full p-1.5 transition-colors"
        >
          <Sun className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setColorScheme('dark')}
          title="深色模式"
          aria-label="深色模式"
          className="bbg-theme-btn bbg-theme-btn-dark relative z-[1] flex cursor-pointer items-center justify-center rounded-full p-1.5 transition-colors"
        >
          <Moon className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
      title={isDark ? '当前深色模式，点击切换浅色' : '当前浅色模式，点击切换深色'}
      onClick={() => setColorScheme(computedScheme === 'dark' ? 'light' : 'dark')}
      className="bbg-theme-switch relative inline-flex h-8 w-[58px] shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors"
    >
      <span ref={thumbRef} className="bbg-theme-switch-thumb" aria-hidden="true" />
      <span className="bbg-theme-btn bbg-theme-btn-light relative z-[1] flex h-6 w-6 items-center justify-center">
        <Sun className="h-3.5 w-3.5" />
      </span>
      <span className="bbg-theme-btn bbg-theme-btn-dark relative z-[1] ml-auto flex h-6 w-6 items-center justify-center">
        <Moon className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
