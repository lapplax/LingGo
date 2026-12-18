import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActionIcon, Badge, Popover, Tabs, TextInput } from '@mantine/core';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface GroupedSelectOption {
  value: string;
  label: string;
  groupCode: string;
  groupName?: string;
}

export interface GroupedSelectTab {
  code: string;
  name: string;
}

interface BaseGroupedSelectProps {
  label?: string;
  placeholder?: string;
  tabs: GroupedSelectTab[];
  options: GroupedSelectOption[];
  icon?: ReactNode;
  searchPlaceholder?: string;
  manualPlaceholder?: string;
  emptyText?: string;
  noDataText?: string;
  selectAllLabel?: string;
  selectedCountFormatter?: (count: number) => string;
  clearAriaLabel?: string;
  clearable?: boolean;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  w?: number | string;
}

export interface SingleGroupedSelectProps extends BaseGroupedSelectProps {
  multiple?: false;
  value?: string;
  onChange?: (value: string) => void;
}

export interface MultiGroupedSelectProps extends BaseGroupedSelectProps {
  multiple: true;
  value?: string[];
  onChange?: (value: string[]) => void;
}

export type GroupedSelectProps = SingleGroupedSelectProps | MultiGroupedSelectProps;

export function GroupedSelect(props: GroupedSelectProps) {
  const {
    label,
    placeholder = props.multiple ? '请选择（支持多选）' : '请选择或输入',
    tabs,
    options,
    icon,
    searchPlaceholder = '搜索名称或 ID',
    manualPlaceholder = props.multiple ? '直填 ID（逗号分隔）' : '直填 ID',
    emptyText = '暂无匹配项',
    noDataText = '暂无可选项，可在上方输入框直填 ID 后按回车添加',
    selectAllLabel = '全选本组',
    selectedCountFormatter = (count: number) => `已选 ${count} 项`,
    clearAriaLabel = '清除选择',
    clearable = true,
    disabled = false,
    size = 'sm',
    w,
  } = props;

  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState('');
  const [manualInput, setManualInput] = useState('');

  const selectedValues = useMemo(() => {
    if (props.multiple) return props.value ?? [];
    return props.value ? [props.value] : [];
  }, [props.multiple, props.value]);

  const emitValues = (next: string[]) => {
    if (props.multiple) {
      props.onChange?.(next);
    } else {
      props.onChange?.(next[0] ?? '');
      setOpened(false);
    }
  };

  const toggleOption = (val: string) => {
    if (props.multiple) {
      const exists = selectedValues.includes(val);
      emitValues(exists ? selectedValues.filter((v) => v !== val) : [...selectedValues, val]);
    } else {
      emitValues(selectedValues.includes(val) ? [] : [val]);
    }
  };

  const effectiveTabs = tabs.length > 0 ? tabs : [{ code: 'all', name: '全部' }];
  const [activeTab, setActiveTab] = useState<string | null>(effectiveTabs[0]?.code ?? 'all');

  useEffect(() => {
    if (effectiveTabs.length > 0 && !effectiveTabs.some((t) => t.code === activeTab)) {
      setActiveTab(effectiveTabs[0].code);
    }
  }, [effectiveTabs, activeTab]);

  const labelByValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const displayLabel =
    selectedValues.length === 0
      ? placeholder
      : props.multiple
        ? selectedValues.length <= 2
          ? selectedValues.map((v) => labelByValue.get(v) ?? v).join(', ')
          : selectedCountFormatter(selectedValues.length)
        : labelByValue.get(selectedValues[0]) ?? selectedValues[0];

  const handleManualCommit = () => {
    const tokens = manualInput
      .split(/[\s,，]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    if (props.multiple) {
      emitValues(Array.from(new Set([...selectedValues, ...tokens])));
    } else {
      emitValues([tokens[0]]);
    }
    setManualInput('');
  };

  const heightClass = size === 'xs' ? 'h-[30px]' : size === 'md' ? 'h-[42px]' : 'h-[36px]';

  return (
    <div className="flex flex-col gap-1" style={{ width: w }}>
      {label && <span className="text-[13px] font-medium text-[var(--bbg-text-primary)]">{label}</span>}
      <Popover
        opened={opened}
        onChange={setOpened}
        position="bottom-start"
        middlewares={{ flip: true, shift: { padding: 12 } }}
        shadow="md"
        radius="md"
        withinPortal
      >
        <Popover.Target>
          <div
            key={selectedValues.join(',')}
            role="button"
            tabIndex={disabled ? -1 : 0}
            onClick={() => {
              if (!disabled) setOpened((o) => !o);
            }}
            onKeyDown={(e) => {
              if (!disabled && (e.key === 'Enter' || e.key === ' ')) setOpened((o) => !o);
            }}
            className={`flex ${heightClass} min-w-[140px] cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--bbg-border)] bg-[var(--bbg-surface)] px-2.5 text-sm bbg-press hover:border-[var(--bbg-hover-border)] ${selectedValues.length > 0 ? 'bbg-trigger-flash' : ''} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {icon}
              <span className={`truncate text-xs ${selectedValues.length > 0 ? 'text-[var(--bbg-text-primary)]' : 'text-[var(--bbg-text-muted)]'}`}>
                {displayLabel}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {clearable && selectedValues.length > 0 && !disabled && (
                <ActionIcon
                  variant="subtle"
                  size="xs"
                  color="gray"
                  aria-label={clearAriaLabel}
                  onClick={(e) => {
                    e.stopPropagation();
                    emitValues([]);
                  }}
                >
                  <X size={13} />
                </ActionIcon>
              )}
              <ChevronDown size={14} className="text-[var(--bbg-text-muted)]" />
            </div>
          </div>
        </Popover.Target>
        <Popover.Dropdown
          p="sm"
          style={{ width: 'min(580px, calc(100vw - 24px))', maxWidth: 'calc(100vw - 24px)', overflow: 'hidden' }}
          className="border-[var(--bbg-border)] bg-[var(--bbg-surface)]"
        >
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <TextInput
                size="xs"
                className="min-w-0 flex-1"
                placeholder={searchPlaceholder}
                leftSection={<Search size={13} />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
              />
              <TextInput
                size="xs"
                w={180}
                className="shrink-0"
                placeholder={manualPlaceholder}
                value={manualInput}
                onChange={(e) => setManualInput(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleManualCommit();
                  }
                }}
              />
            </div>

            {options.length > 0 ? (
              <Tabs value={activeTab} onChange={setActiveTab} variant="default" className="min-w-0 max-w-full">
                <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto', maxWidth: '100%', paddingBottom: 4 }}>
                  {effectiveTabs.map((tab) => {
                    const tabOpts = options.filter((o) => tab.code === 'all' || o.groupCode === tab.code);
                    const count = tabOpts.filter((o) => selectedValues.includes(o.value)).length;
                    return (
                      <Tabs.Tab key={tab.code} value={tab.code} size="xs" className="shrink-0 whitespace-nowrap">
                        <span className="flex items-center gap-1.5 text-xs">
                          <span>{tab.name}</span>
                          {count > 0 && (
                            <Badge key={count} size="xs" variant="filled" className="bbg-badge-pop">
                              {count}
                            </Badge>
                          )}
                        </span>
                      </Tabs.Tab>
                    );
                  })}
                </Tabs.List>
                {effectiveTabs.map((tab) => {
                  const kw = search.trim().toLowerCase();
                  const tabOpts = options.filter(
                    (o) =>
                      (tab.code === 'all' || o.groupCode === tab.code) &&
                      (!kw || o.label.toLowerCase().includes(kw) || o.value.toLowerCase().includes(kw)),
                  );
                  const allSelected = tabOpts.length > 0 && tabOpts.every((o) => selectedValues.includes(o.value));
                  return (
                    <Tabs.Panel key={tab.code} value={tab.code} pt="xs">
                      {tabOpts.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[var(--bbg-text-muted)]">{emptyText}</div>
                      ) : (
                        <div className="grid max-h-[260px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3">
                          {props.multiple && (
                            <button
                              type="button"
                              onClick={() => {
                                const ids = tabOpts.map((o) => o.value);
                                emitValues(
                                  allSelected
                                    ? selectedValues.filter((v) => !ids.includes(v))
                                    : Array.from(new Set([...selectedValues, ...ids])),
                                );
                              }}
                              className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium bbg-press ${allSelected ? 'bbg-select-pop border-[var(--bbg-mtai-filled-bg)] bg-[var(--bbg-mtai-filled-bg)] text-[var(--bbg-mtai-filled-fg)] hover:bg-[var(--bbg-mtai-filled-hover)]' : 'border-[var(--bbg-border)] bg-[var(--bbg-surface-subtle)] text-[var(--bbg-text-primary)] hover:bg-[var(--bbg-hover-surface)] hover:border-[var(--bbg-hover-border)]'}`}
                            >
                              {allSelected && <Check size={12} className="bbg-check-pop" />}
                              <span>{selectAllLabel}</span>
                            </button>
                          )}
                          {tabOpts.map((opt) => {
                            const active = selectedValues.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleOption(opt.value)}
                                className={`flex cursor-pointer items-center gap-1.5 truncate rounded-md border px-2.5 py-1.5 text-left text-xs bbg-press ${active ? 'bbg-select-pop border-[var(--bbg-mtai-filled-bg)] bg-[var(--bbg-mtai-filled-bg)] text-[var(--bbg-mtai-filled-fg)] font-semibold hover:bg-[var(--bbg-mtai-filled-hover)]' : 'border-[var(--bbg-border)] bg-[var(--bbg-surface-subtle)] text-[var(--bbg-text-primary)] hover:bg-[var(--bbg-hover-surface)] hover:border-[var(--bbg-hover-border)]'}`}
                                title={opt.label}
                              >
                                {active && <Check size={12} className="shrink-0 bbg-check-pop" />}
                                <span className="truncate">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </Tabs.Panel>
                  );
                })}
              </Tabs>
            ) : (
              <div className="rounded-md border border-dashed border-[var(--bbg-border)] px-3 py-4 text-center text-xs text-[var(--bbg-text-muted)]">
                {noDataText}
              </div>
            )}
          </div>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
}
