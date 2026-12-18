import { useMemo } from 'react';
import { parseDateTimeString } from './datePresets';

export interface TimezoneEntry {
  key: string;
  label: string;
  timezone: string;
}

function getTimezoneOffsetMs(date: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  return asUtc - date.getTime();
}

export function convertBetweenTimezones(
  value: string,
  sourceTimezone: string,
  targetTimezone: string,
): string | null {
  const wall = parseDateTimeString(value);
  if (!wall) return null;
  try {
    const approxUtc = new Date(
      Date.UTC(wall.getFullYear(), wall.getMonth(), wall.getDate(), wall.getHours(), wall.getMinutes(), wall.getSeconds()),
    );
    const srcOffset = getTimezoneOffsetMs(approxUtc, sourceTimezone);
    const actualUtc = new Date(approxUtc.getTime() - srcOffset);
    const formatter = new Intl.DateTimeFormat('zh-CN', {
      timeZone: targetTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(actualUtc);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hh = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}:${map.second}`;
  } catch {
    return null;
  }
}

export interface TimezoneTipProps {
  value: string | [string, string] | null | undefined;
  zones: TimezoneEntry[];
  sourceTimezone?: string;
}

export function TimezoneTip({ value, zones, sourceTimezone = 'Asia/Shanghai' }: TimezoneTipProps) {
  const rows = useMemo(() => {
    if (!value || zones.length === 0) return [];
    return zones
      .map((zone) => {
        if (Array.isArray(value)) {
          const [start, end] = value;
          const s = start ? convertBetweenTimezones(start, sourceTimezone, zone.timezone) : null;
          const e = end ? convertBetweenTimezones(end, sourceTimezone, zone.timezone) : null;
          if (!s && !e) return null;
          return { key: zone.key, label: zone.label, text: `${s ?? '-'} ~ ${e ?? '-'}` };
        }
        const single = convertBetweenTimezones(value, sourceTimezone, zone.timezone);
        return single ? { key: zone.key, label: zone.label, text: single } : null;
      })
      .filter((item): item is { key: string; label: string; text: string } => Boolean(item));
  }, [value, zones, sourceTimezone]);

  if (rows.length === 0) return null;

  return (
    <div className="flex flex-col gap-1 border-b border-[var(--bbg-border)] px-3 py-2 text-xs font-mono">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-[var(--bbg-text-muted)]">{row.label}</span>
          <span className="truncate font-semibold text-[var(--bbg-text-primary)]">{row.text}</span>
        </div>
      ))}
    </div>
  );
}
