import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Button, Popover, TextInput } from '@mantine/core';
import { Calendar, X } from 'lucide-react';
import { DateCalendar } from './DateCalendar';
import { formatLocalDateTime, getTodayEndString, getTodayStartString, parseDateTimeString } from './datePresets';
import { TimezoneTip, type TimezoneEntry } from './TimezoneTip';

export interface DatePickerProps {
  label?: string;
  placeholder?: string;
  value?: string | null;
  onChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  disablePast?: boolean;
  needConfirm?: boolean;
  size?: 'xs' | 'sm' | 'md';
  w?: number | string;
  zones?: TimezoneEntry[];
  sourceTimezone?: string;
}

export function DatePicker({
  label,
  placeholder = 'YYYY-MM-DD HH:mm:ss',
  value,
  onChange,
  required,
  disabled,
  clearable = true,
  disablePast,
  needConfirm = false,
  size = 'sm',
  w,
  zones = [],
  sourceTimezone,
}: DatePickerProps) {
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState<string>(value ?? '');
  const parsed = useMemo(() => parseDateTimeString(draft || value), [draft, value]);
  const [viewYear, setViewYear] = useState(() => (parsed ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed ?? new Date()).getMonth());

  useEffect(() => {
    setDraft(value ?? '');
    const p = parseDateTimeString(value);
    if (p) {
      setViewYear(p.getFullYear());
      setViewMonth(p.getMonth());
    }
  }, [value]);

  const timeBase = parsed ?? new Date();

  const applyValue = (next: string) => {
    setDraft(next);
    if (!needConfirm) onChange?.(next);
  };

  const handleSelectDay = (day: Date) => {
    const next = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      timeBase.getHours(),
      timeBase.getMinutes(),
      timeBase.getSeconds(),
    );
    applyValue(formatLocalDateTime(next));
  };

  const handleTimeChange = (hours: number, minutes: number, seconds: number) => {
    const base = parsed ?? new Date();
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, seconds);
    applyValue(formatLocalDateTime(next));
  };

  const handleClear = () => {
    setDraft('');
    onChange?.('');
    setOpened(false);
  };

  const handleConfirm = () => {
    onChange?.(draft);
    setOpened(false);
  };

  const presets = [
    { label: '今日开始', value: getTodayStartString },
    { label: '今日结束', value: getTodayEndString },
    { label: '此刻', value: () => formatLocalDateTime(new Date()) },
  ];

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" radius="md" withinPortal>
      <Popover.Target>
        <TextInput
          label={label}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          size={size}
          w={w}
          value={draft}
          onChange={(e) => {
            const val = e.currentTarget.value;
            setDraft(val);
            const p = parseDateTimeString(val);
            if (p) {
              setViewYear(p.getFullYear());
              setViewMonth(p.getMonth());
            }
            if (!needConfirm) onChange?.(val);
          }}
          onFocus={() => {
            if (!disabled) setOpened(true);
          }}
          leftSection={<Calendar size={14} className="text-[var(--bbg-text-muted)]" />}
          rightSection={
            clearable && draft && !disabled ? (
              <ActionIcon
                variant="subtle"
                size="xs"
                color="gray"
                aria-label="清除时间"
                onClick={(e) => {
                  e.stopPropagation();
                  handleClear();
                }}
              >
                <X size={13} />
              </ActionIcon>
            ) : null
          }
          classNames={{ input: 'font-mono text-xs' }}
        />
      </Popover.Target>
      <Popover.Dropdown p={0} className="overflow-hidden border-[var(--bbg-border)] bg-[var(--bbg-surface)]">
        {zones.length > 0 && <TimezoneTip value={draft || null} zones={zones} sourceTimezone={sourceTimezone} />}
        <div className="p-3">
          <DateCalendar
            viewYear={viewYear}
            viewMonth={viewMonth}
            onViewChange={(y, m) => {
              setViewYear(y);
              setViewMonth(m);
            }}
            selectedDate={parsed}
            onSelectDay={handleSelectDay}
            disablePast={disablePast}
            timeValue={timeBase}
            onTimeChange={handleTimeChange}
          />
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--bbg-border)] pt-2">
            <div className="flex items-center gap-1">
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const next = preset.value();
                    const p = parseDateTimeString(next);
                    if (p) {
                      setViewYear(p.getFullYear());
                      setViewMonth(p.getMonth());
                    }
                    applyValue(next);
                  }}
                  className="cursor-pointer rounded-md border border-[var(--bbg-border)] px-2 py-0.5 text-xs text-[var(--bbg-text-secondary)] hover:bg-[var(--bbg-hover-surface)] hover:border-[var(--bbg-hover-border)] hover:text-[var(--bbg-text-primary)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {needConfirm && (
              <Button size="xs" onClick={handleConfirm}>
                确定
              </Button>
            )}
          </div>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
