'use client';

import React from 'react';
import AdminDotArrowIcon from './AdminDotArrowIcon';

export interface AdminDotButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: React.ReactNode;
  /** 箭头与点阵扫光方向：left（返回/从右向左）、right（进入/从左向右）、none（无箭头） */
  direction?: 'left' | 'right' | 'none';
  /** 语义色调：default（标准）、subtle（次级轻量）、fresh（待初始化琥珀高亮）、archived（已归档弱化只读） */
  tone?: 'default' | 'subtle' | 'fresh' | 'archived';
  /** 尺寸：sm（32px）或 md（36px，默认） */
  size?: 'sm' | 'md';
  /** 是否撑满容器宽度 */
  fullWidth?: boolean;
  /** 加载态（自动禁用并防止重复触发） */
  loading?: boolean;
}

/**
 * LingGo 框架无关的点阵方向语义按钮：
 * - 不直接暴露底层 UI 库（如 Mantine）私有类名或样式，后续替换底层 UI 底座零业务改动
 * - 内置 9 点阵方向箭头、常驻静止点阵底纹、方向扫光与整像素按压防发糊机制
 * - 自动适配亮色 / 暗色 / 极简蓝全主题与 prefers-reduced-motion 降级
 */
export default function AdminDotButton({
  children,
  direction = 'right',
  tone = 'default',
  size = 'md',
  fullWidth = false,
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  ...rest
}: AdminDotButtonProps) {
  const isDisabled = disabled || loading;
  const dirClass = direction === 'left' ? 'bbg-dot-btn--left' : 'bbg-dot-btn--right';
  const toneClass =
    tone === 'subtle'
      ? 'bbg-dot-btn--subtle'
      : tone === 'fresh'
        ? 'bbg-dot-btn--fresh'
        : tone === 'archived'
          ? 'bbg-dot-btn--archived'
          : '';
  const sizeClass = size === 'sm' ? 'bbg-dot-btn--sm' : '';
  const widthClass = fullWidth ? 'bbg-dot-btn--full' : '';

  const mergedClass = [
    'bbg-dot-btn',
    dirClass,
    toneClass,
    sizeClass,
    widthClass,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      disabled={isDisabled}
      data-loading={loading ? 'true' : undefined}
      className={mergedClass}
      {...rest}
    >
      {direction === 'left' && <AdminDotArrowIcon direction="left" />}
      <span className="bbg-dot-btn__label">{children}</span>
      {direction === 'right' && <AdminDotArrowIcon direction="right" />}
    </button>
  );
}
