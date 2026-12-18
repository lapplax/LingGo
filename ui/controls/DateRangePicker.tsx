import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Button, Popover } from '@mantine/core';
import { Calendar, X } from 'lucide-react';
import { DateCalendar } from './DateCalendar';
import { formatLocalDateTime, getDateRangePresets, parseDateTimeString } from './datePresets';
import { TimezoneTip, type TimezoneEntry } from './TimezoneTip';

export interface DateRangePickerProps {
  label?: string;
  startValue: string;
  endValue: string;
  onChange: (start: string, end: string) => void;
  disabled?: boolean;
  clearable?: boolean;
  size?: 'xs' | 'sm' | 'md';
  w?: number | string;
  zones?: TimezoneEntry[];
  sourceTimezone?: string;
}

export function DateRangePicker({
  label = '时间范围',
  startValue,
  endValue,
  onChange,
  disabled,
  clearable = true,
  size = 'sm',
  w = 340,
  zones = [],
  sourceTimezone,
}: DateRangePickerProps) {
  const [opened, setOpened] = useState(false);
  const [draftStart, setDraftStart] = useState(startValue);
  const [draftEnd, setDraftEnd] = useState(endValue);
  const [selectingEnd, setSelectingEnd] = useState(false);

  const presets = useMemo(() => getDateRangePresets(), []);
  const startDate = useMemo(() => parseDateTimeString(draftStart), [draftStart]);
  const endDate = useMemo(() => parseDateTimeString(draftEnd), [draftEnd]);

  const initialView = startDate ?? new Date();
  const [viewYear, setViewYear] = useState(initialView.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialView.getMonth());

  useEffect(() => {
    setDraftStart(startValue);
    setDraftEnd(endValue);
  }, [startValue, endValue]);

  const handleSelectDay = (day: Date) => {
    if (!selectingEnd) {
      const base = startDate ?? new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0);
      const next = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        base.getHours(),
        base.getMinutes(),
        base.getSeconds(),
      );
      setDraftStart(formatLocalDateTime(next));
      setSelectingEnd(true);
    } else {
      const base = endDate ?? new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59);
      const next = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        base.getHours(),
        base.getMinutes(),
        base.getSeconds(),
      );
      const nextStr = formatLocalDateTime(next);
      if (startDate && next < startDate) {
        setDraftStart(nextStr);
        setDraftEnd(draftStart);
      } else {
        setDraftEnd(nextStr);
      }
      setSelectingEnd(false);
    }
  };

  const handleTimeChange = (hours: number, minutes: number, seconds: number) => {
    if (!selectingEnd) {
      const base = startDate ?? new Date();
      setDraftStart(formatLocalDateTime(new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, seconds)));
    } else {
      const base = endDate ?? new Date();
      setDraftEnd(formatLocalDateTime(new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, seconds)));
    }
  };

  const handleConfirm = () => {
    onChange(draftStart, draftEnd);
    setOpened(false);
  };

  const handleClear = () => {
    setDraftStart('');
    setDraftEnd('');
    onChange('', '');
    setOpened(false);
  };

  const displayText =
    startValue || endValue ? `${startValue || '未设置'} ~ ${endValue || '未设置'}` : '请选择时间范围';
  const heightClass = size === 'xs' ? 'h-[30px]' : size === 'md' ? 'h-[42px]' : 'h-[36px]';

  return (
    <div className="flex flex-col gap-1" style={{ width: w }}>
      {label && <span className="text-[13px] font-medium text-[var(--bbg-text-primary)]">{label}</span>}
      <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" radius="md" withinPortal>
        <Popover.Target>
          <div
            key={`${startValue}|${endValue}`}
            role="button"
            tabIndex={disabled ? -1 : 0}
            onClick={() => {
              if (!disabled) setOpened((o) => !o);
            }}
            onKeyDown={(e) => {
              if (!disabled && (e.key === 'Enter' || e.key === ' ')) setOpened((o) => !o);
            }}
            className={`flex ${heightClass} cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--bbg-border)] bg-[var(--bbg-surface)] px-2.5 text-xs bbg-press hover:border-[var(--bbg-hover-border)] ${startValue || endValue ? 'bbg-trigger-flash' : ''} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Calendar size={14} className="shrink-0 text-[var(--bbg-text-muted)]" />
              <span
                className={`truncate font-mono ${startValue || endValue ? 'text-[var(--bbg-text-primary)]' : 'text-[var(--bbg-text-muted)]'}`}
              >
                {displayText}
              </span>
            </div>
            {clearable && (startValue || endValue) && !disabled && (
              <ActionIcon
                variant="subtle"
                size="xs"
                color="gray"
                aria-label="清除时间范围"
                onClick={(e) => {
                  e.stopPropagation();
                  handleClear();
                }}
              >
                <X size={13} />
              </ActionIcon>
            )}
          </div>
        </Popover.Target>
        <Popover.Dropdown p={0} className="overflow-hidden border-[var(--bbg-border)] bg-[var(--bbg-surface)]">
          {zones.length > 0 && (
            <TimezoneTip
              value={draftStart || draftEnd ? [draftStart, draftEnd] : null}
              zones={zones}
              sourceTimezone={sourceTimezone}
            />
          )}
          <div className="flex">
            <div className="flex w-[108px] flex-col gap-0.5 border-r border-[var(--bbg-border)] p-2 max-h-[360px] overflow-y-auto">
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    setDraftStart(preset.start);
                    setDraftEnd(preset.end);
                    const p = parseDateTimeString(preset.start);
                    if (p) {
                      setViewYear(p.getFullYear());
                      setViewMonth(p.getMonth());
                    }
                    onChange(preset.start, preset.end);
                    setOpened(false);
                  }}
                  className="cursor-pointer rounded-md px-2 py-1 text-left text-xs text-[var(--bbg-text-secondary)] hover:bg-[var(--bbg-hover-surface)] hover:text-[var(--bbg-text-primary)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectingEnd(false)}
                  className={`cursor-pointer rounded-md border px-2 py-1 font-mono ${!selectingEnd ? 'border-[var(--bbg-border-strong)] bg-[var(--bbg-hover-surface)] text-[var(--bbg-text-primary)] font-semibold' : 'border-[var(--bbg-border)] text-[var(--bbg-text-muted)]'}`}
                >
                  {draftStart || '开始时间'}
                </button>
                <span className="text-[var(--bbg-text-muted)]">~</span>
                <button
                  type="button"
                  onClick={() => setSelectingEnd(true)}
                  className={`cursor-pointer rounded-md border px-2 py-1 font-mono ${selectingEnd ? 'border-[var(--bbg-border-strong)] bg-[var(--bbg-hover-surface)] text-[var(--bbg-text-primary)] font-semibold' : 'border-[var(--bbg-border)] text-[var(--bbg-text-muted)]'}`}
                >
                  {draftEnd || '结束时间'}
                </button>
              </div>
              <DateCalendar
                viewYear={viewYear}
                viewMonth={viewMonth}
                onViewChange={(y, m) => {
                  setViewYear(y);
                  setViewMonth(m);
                }}
                selectedDate={null}
                rangeStart={startDate}
                rangeEnd={endDate}
                onSelectDay={handleSelectDay}
                timeValue={selectingEnd ? (endDate ?? new Date()) : (startDate ?? new Date())}
                onTimeChange={handleTimeChange}
                timeLabel={selectingEnd ? '结束时间' : '开始时间'}
              />
              <div className="flex items-center justify-end gap-2 border-t border-[var(--bbg-border)] pt-2">
                <Button size="xs" variant="default" onClick={() => setOpened(false)}>
                  取消
                </Button>
                <Button size="xs" onClick={handleConfirm}>
                  确定
                </Button>
              </div>
            </div>
          </div>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
}
