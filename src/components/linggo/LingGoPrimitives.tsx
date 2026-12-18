'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';

export type LgTone = 'blue' | 'teal' | 'yellow' | 'orange' | 'red' | 'gray';

const BADGE_TONE_CLASS: Record<LgTone, string> = {
  blue: 'bg-blue-500/12 text-blue-700 border-blue-500/25 dark:bg-blue-500/18 dark:text-blue-300 dark:border-blue-400/30',
  teal: 'bg-teal-500/12 text-teal-700 border-teal-500/25 dark:bg-teal-500/18 dark:text-teal-300 dark:border-teal-400/30',
  yellow: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/35',
  orange: 'bg-orange-500/14 text-orange-700 border-orange-500/30 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-400/35',
  red: 'bg-red-500/12 text-red-700 border-red-500/28 dark:bg-red-500/20 dark:text-red-300 dark:border-red-400/35',
  gray: 'bg-neutral-500/12 text-neutral-600 border-neutral-400/25 dark:bg-white/10 dark:text-neutral-300 dark:border-white/15',
};

export function LgBadge({
  children,
  color = 'gray',
  variant = 'light',
  size = 'xs',
  leftSection,
  className = '',
}: {
  children: React.ReactNode;
  color?: LgTone | string;
  variant?: 'light' | 'outline';
  size?: 'xs' | 'sm' | string;
  leftSection?: React.ReactNode;
  className?: string;
}) {
  const tone = (color in BADGE_TONE_CLASS ? color : 'gray') as LgTone;
  const toneCls = BADGE_TONE_CLASS[tone];
  const bgOverride = variant === 'outline' ? '!bg-transparent' : '';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border ${size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[10.5px]'} font-semibold leading-tight whitespace-nowrap ${toneCls} ${bgOverride} ${className}`}
    >
      {leftSection}
      <span>{children}</span>
    </span>
  );
}

export function LgCollapse({
  expanded,
  children,
}: {
  expanded: boolean;
  children: React.ReactNode;
}) {
  if (!expanded) return null;
  return <>{children}</>;
}

const BTN_FILLED_CLASS: Record<LgTone, string> = {
  blue: 'bg-[var(--bbg-mtai-primary-bg,#262624)] text-[var(--bbg-mtai-primary-fg,#fafafa)] hover:bg-[var(--bbg-mtai-primary-hover,#171716)] border-transparent',
  teal: 'bg-teal-600 text-white hover:bg-teal-700 border-transparent',
  yellow: 'bg-amber-500 text-neutral-950 hover:bg-amber-600 border-transparent',
  orange: 'bg-orange-600 text-white hover:bg-orange-700 border-transparent',
  red: 'bg-red-600 text-white hover:bg-red-700 border-transparent',
  gray: 'bg-neutral-700 text-white hover:bg-neutral-800 border-transparent',
};

const BTN_LIGHT_CLASS: Record<LgTone, string> = {
  blue: 'bg-[var(--bbg-mtai-light-bg,rgba(23,23,22,0.07))] text-[var(--bbg-mtai-light-fg,#171716)] hover:bg-[var(--bbg-mtai-light-hover,rgba(23,23,22,0.13))] border-transparent',
  teal: 'bg-teal-500/12 text-teal-700 hover:bg-teal-500/20 dark:text-teal-300 border-transparent',
  yellow: 'bg-amber-500/15 text-amber-800 hover:bg-amber-500/24 dark:text-amber-300 border-transparent',
  orange: 'bg-orange-500/14 text-orange-700 hover:bg-orange-500/22 dark:text-orange-300 border-transparent',
  red: 'bg-red-500/12 text-red-700 hover:bg-red-500/20 dark:text-red-300 border-transparent',
  gray: 'bg-neutral-500/12 text-neutral-700 hover:bg-neutral-500/20 dark:text-neutral-200 border-transparent',
};

export function LgButton({
  children,
  variant = 'filled',
  color = 'blue',
  size = 'xs',
  fullWidth = false,
  loading = false,
  disabled = false,
  leftSection,
  onClick,
  className = '',
  type = 'button',
}: {
  children: React.ReactNode;
  variant?: 'filled' | 'light' | 'default' | 'subtle';
  color?: LgTone | string;
  size?: 'xs' | 'compact-xs';
  fullWidth?: boolean;
  loading?: boolean;
  disabled?: boolean;
  leftSection?: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
}) {
  const tone = (color in BTN_FILLED_CLASS ? color : 'blue') as LgTone;
  const variantCls =
    variant === 'filled'
      ? BTN_FILLED_CLASS[tone]
      : variant === 'light'
        ? BTN_LIGHT_CLASS[tone]
        : variant === 'subtle'
          ? 'bg-transparent text-[var(--bbg-text-muted,#73736e)] hover:bg-[var(--bbg-surface-hover,rgba(23,23,22,0.06))] hover:text-[var(--bbg-text,#171716)] border-transparent'
          : 'bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] border-[var(--bbg-border-strong,#d4d4d1)] hover:bg-[var(--bbg-surface-subtle,#f6f6f4)]';
  const sizeCls =
    size === 'compact-xs'
      ? 'h-6 px-2.5 text-[11px] gap-1'
      : 'h-7 px-3 text-xs gap-1.5';
  return (
    <button
      type={type}
      disabled={disabled || loading}
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center justify-center rounded-md border font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
        fullWidth ? 'w-full' : ''
      } ${sizeCls} ${variantCls} ${className}`}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : leftSection}
      <span>{children}</span>
    </button>
  );
}

export function LgIconButton({
  children,
  size = 'sm',
  variant = 'subtle',
  loading = false,
  disabled = false,
  title,
  'aria-label': ariaLabel,
  onClick,
  className = '',
}: {
  children: React.ReactNode;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'default' | 'subtle';
  loading?: boolean;
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  className?: string;
}) {
  const sizeCls = size === 'xs' ? 'h-6 w-6' : size === 'md' ? 'h-8 w-8' : 'h-7 w-7';
  const varCls =
    variant === 'default'
      ? 'border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] hover:bg-[var(--bbg-surface-subtle,#f6f6f4)]'
      : 'border border-transparent bg-transparent text-[var(--bbg-text-muted,#73736e)] hover:bg-[var(--bbg-surface-hover,rgba(23,23,22,0.06))] hover:text-[var(--bbg-text,#171716)]';
  return (
    <button
      type="button"
      title={title || ariaLabel}
      aria-label={ariaLabel || title}
      disabled={disabled || loading}
      onClick={onClick}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizeCls} ${varCls} ${className}`}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : children}
    </button>
  );
}

const ALERT_TONE_CLASS: Record<'red' | 'teal' | 'yellow', string> = {
  red: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  teal: 'border-teal-500/30 bg-teal-500/10 text-teal-800 dark:text-teal-300',
  yellow: 'border-amber-500/35 bg-amber-500/12 text-amber-900 dark:text-amber-200',
};

export function LgAlert({
  color = 'yellow',
  icon,
  withCloseButton = false,
  onClose,
  className = '',
  children,
}: {
  color?: 'red' | 'teal' | 'yellow';
  icon?: React.ReactNode;
  withCloseButton?: boolean;
  onClose?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${ALERT_TONE_CLASS[color]} ${className}`}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
      {withCloseButton && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭提示"
          className="shrink-0 cursor-pointer rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function LgSegmented({
  value,
  onChange,
  data,
}: {
  value: string;
  onChange: (val: string) => void;
  data: Array<{ label: string; value: string }>;
}) {
  return (
    <div
      role="radiogroup"
      className="inline-flex items-center rounded-lg border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-subtle,#f6f6f4)] p-0.5"
    >
      {data.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-all whitespace-nowrap ${
              active
                ? 'bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] shadow-xs'
                : 'text-[var(--bbg-text-muted,#73736e)] hover:text-[var(--bbg-text,#171716)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function LgSwitch({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--bbg-text,#171716)]">{label}</div>
        {description && (
          <div className="mt-0.5 text-[11px] text-[var(--bbg-text-muted,#73736e)]">
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
          checked
            ? 'border-transparent bg-[var(--bbg-mtai-primary-bg,#262624)]'
            : 'border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface-subtle,#e5e5e2)]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform dark:bg-neutral-900 ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </label>
  );
}

export function LgTextInput({
  label,
  description,
  placeholder,
  required,
  readOnly,
  disabled,
  value,
  onChange,
  leftSection,
  className = '',
  wrapInput,
}: {
  label?: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  value: string;
  onChange: (val: string) => void;
  leftSection?: React.ReactNode;
  className?: string;
  wrapInput?: (node: React.ReactNode) => React.ReactNode;
}) {
  const inputNode = (
    <div className="relative flex items-center">
      {leftSection && (
        <span className="pointer-events-none absolute left-2.5 flex items-center">
          {leftSection}
        </span>
      )}
      <input
        type="text"
        value={value}
        readOnly={readOnly}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.currentTarget.value)}
        className={`w-full rounded-lg border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] py-1.5 text-xs text-[var(--bbg-text,#171716)] outline-none transition-colors placeholder:text-[var(--bbg-text-muted,#73736e)]/70 focus:border-[var(--bbg-accent,#262624)] disabled:cursor-not-allowed disabled:opacity-60 ${
          leftSection ? 'pl-8 pr-2.5' : 'px-2.5'
        }`}
      />
    </div>
  );
  return (
    <div className={`space-y-1 ${className}`}>
      {label && (
        <div className="text-xs font-medium text-[var(--bbg-text,#171716)]">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </div>
      )}
      {description && (
        <div className="text-[11px] text-[var(--bbg-text-muted,#73736e)]">{description}</div>
      )}
      {wrapInput ? wrapInput(inputNode) : inputNode}
    </div>
  );
}

export function LgPasswordInput({
  label,
  description,
  placeholder,
  disabled,
  value,
  onChange,
  wrapInput,
}: {
  label?: string;
  description?: string;
  placeholder?: string;
  disabled?: boolean;
  value: string;
  onChange: (val: string) => void;
  wrapInput?: (node: React.ReactNode) => React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const inputNode = (
    <div className="relative flex items-center">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.currentTarget.value)}
        className="w-full rounded-lg border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] py-1.5 pl-2.5 pr-8 text-xs text-[var(--bbg-text,#171716)] outline-none transition-colors placeholder:text-[var(--bbg-text-muted,#73736e)]/70 focus:border-[var(--bbg-accent,#262624)] disabled:cursor-not-allowed disabled:opacity-60"
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? '隐藏密钥' : '显示密钥'}
        className="absolute right-2 inline-flex cursor-pointer items-center text-[var(--bbg-text-muted,#73736e)] hover:text-[var(--bbg-text,#171716)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
  return (
    <div className="space-y-1">
      {label && <div className="text-xs font-medium text-[var(--bbg-text,#171716)]">{label}</div>}
      {description && (
        <div className="text-[11px] text-[var(--bbg-text-muted,#73736e)]">{description}</div>
      )}
      {wrapInput ? wrapInput(inputNode) : inputNode}
    </div>
  );
}

export function LgNumberInput({
  label,
  value,
  onChange,
  min = 0,
  step = 0.05,
  className = '',
}: {
  label?: string;
  value: number | string;
  onChange: (val: string) => void;
  min?: number;
  step?: number;
  className?: string;
}) {
  return (
    <div className={`space-y-1 ${className}`}>
      {label && <div className="text-[11px] font-medium text-[var(--bbg-text,#171716)]">{label}</div>}
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        className="w-full rounded-lg border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] px-2.5 py-1 text-xs text-[var(--bbg-text,#171716)] outline-none transition-colors focus:border-[var(--bbg-accent,#262624)]"
      />
    </div>
  );
}

export function LgSelect({
  value,
  onChange,
  data,
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  data: Array<{ value: string; label: string }>;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      className={`cursor-pointer rounded-lg border border-[var(--bbg-border-strong,#d4d4d1)] bg-[var(--bbg-surface,#ffffff)] px-2.5 py-1.5 text-xs text-[var(--bbg-text,#171716)] outline-none transition-colors focus:border-[var(--bbg-accent,#262624)] ${className}`}
    >
      {data.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export function LgModal({
  opened,
  onClose,
  title,
  maxWidth = 880,
  zIndex = 400,
  bare = false,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  maxWidth?: number;
  zIndex?: number;
  bare?: boolean;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!opened) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opened, onClose]);

  if (!mounted || !opened) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      style={{ zIndex }}
      className="fixed inset-0 flex items-center justify-center p-4"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[var(--bbg-overlay,rgba(0,0,0,0.45))] backdrop-blur-[3px]"
      />
      <div
        style={{ maxWidth, width: '100%' }}
        className={
          bare
            ? 'relative z-10 max-h-[90vh]'
            : 'relative z-10 flex max-h-[90vh] flex-col overflow-hidden rounded-xl border border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface-elevated,#ffffff)] text-[var(--bbg-text,#171716)] shadow-[var(--bbg-shadow-lg)]'
        }
      >
        {!bare && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--bbg-border,#e5e5e2)] px-4 py-3">
            <div className="min-w-0 flex-1 text-sm font-semibold">{title}</div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭弹窗"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--bbg-text-muted,#73736e)] transition-colors hover:bg-[var(--bbg-surface-hover,rgba(23,23,22,0.06))] hover:text-[var(--bbg-text,#171716)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {bare ? children : <div className="overflow-y-auto p-4">{children}</div>}
      </div>
    </div>,
    document.body
  );
}

export function LgDrawer({
  opened,
  onClose,
  width,
  transitionMs = 180,
  header,
  className = '',
  children,
}: {
  opened: boolean;
  onClose: () => void;
  width: number;
  transitionMs?: number;
  header: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!opened) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opened, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      aria-hidden={!opened}
      className={`fixed inset-0 z-[300] ${opened ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      <div
        onClick={onClose}
        style={{ transitionDuration: `${transitionMs}ms` }}
        className={`fixed inset-0 bg-[var(--bbg-overlay,rgba(0,0,0,0.38))] backdrop-blur-[2px] transition-opacity ${
          opened ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <aside
        role="dialog"
        aria-modal={opened}
        style={{
          width: `min(${width}px, 100vw)`,
          transitionDuration: `${transitionMs}ms`,
        }}
        className={`fixed bottom-0 right-0 top-0 z-10 flex flex-col border-l border-[var(--bbg-border,#e5e5e2)] bg-[var(--bbg-surface,#ffffff)] text-[var(--bbg-text,#171716)] shadow-[var(--bbg-shadow-lg)] transition-transform ease-out ${
          opened ? 'translate-x-0' : 'translate-x-full'
        } ${className}`}
      >
        <div className="flex min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--bbg-mtai-border,rgba(128,128,128,0.2))] px-3.5 py-2.5">
          <div className="min-w-0 flex-1">{header}</div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭助手抽屉"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--bbg-text-muted,#73736e)] transition-colors hover:bg-[var(--bbg-surface-hover,rgba(23,23,22,0.06))] hover:text-[var(--bbg-text,#171716)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex h-[calc(100vh-56px)] flex-row overflow-hidden">
          {children}
        </div>
      </aside>
    </div>,
    document.body
  );
}
