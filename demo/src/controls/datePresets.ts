export const DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';

export interface DateRangePreset {
  key: string;
  label: string;
  start: string;
  end: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function startOfIsoWeek(date: Date): Date {
  const d = startOfDay(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(d, diff);
}

function endOfIsoWeek(date: Date): Date {
  return endOfDay(addDays(startOfIsoWeek(date), 6));
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 0);
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 0, 0, 0, 0);
}

function startOfQuarter(date: Date): Date {
  const qMonth = Math.floor(date.getMonth() / 3) * 3;
  return new Date(date.getFullYear(), qMonth, 1, 0, 0, 0, 0);
}

function endOfQuarter(date: Date): Date {
  const qMonth = Math.floor(date.getMonth() / 3) * 3 + 3;
  return new Date(date.getFullYear(), qMonth, 0, 23, 59, 59, 0);
}

function startOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 0, 1, 0, 0, 0, 0);
}

function endOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 11, 31, 23, 59, 59, 0);
}

function makePreset(key: string, label: string, start: Date, end: Date): DateRangePreset {
  return {
    key,
    label,
    start: formatLocalDateTime(start),
    end: formatLocalDateTime(end),
  };
}

export function getDateRangePresets(now: Date = new Date()): DateRangePreset[] {
  const lastWeek = addDays(now, -7);
  const nextWeek = addDays(now, 7);
  const prevMonthDate = addMonths(now, -1);
  const nextMonthDate = addMonths(now, 1);
  const prevYearDate = new Date(now.getFullYear() - 1, 0, 1);
  const nextYearDate = new Date(now.getFullYear() + 1, 0, 1);

  return [
    makePreset('today', '今日', startOfDay(now), endOfDay(now)),
    makePreset('prev_7_days', '前七日', startOfDay(addDays(now, -7)), endOfDay(now)),
    makePreset('next_7_days', '后七日', startOfDay(now), endOfDay(addDays(now, 7))),
    makePreset('prev_1_week', '上周', startOfIsoWeek(lastWeek), endOfIsoWeek(lastWeek)),
    makePreset('this_week', '本周', startOfIsoWeek(now), endOfIsoWeek(now)),
    makePreset('next_1_week', '下周', startOfIsoWeek(nextWeek), endOfIsoWeek(nextWeek)),
    makePreset('prev_30_days', '前30天', startOfDay(addDays(now, -30)), endOfDay(now)),
    makePreset('this_month', '本月', startOfMonth(now), endOfMonth(now)),
    makePreset('prev_1_month', '上个月', startOfMonth(prevMonthDate), endOfMonth(prevMonthDate)),
    makePreset('next_1_month', '下个月', startOfMonth(nextMonthDate), endOfMonth(nextMonthDate)),
    makePreset('this_quarter', '本季', startOfQuarter(now), endOfQuarter(now)),
    makePreset('this_year', '今年', startOfYear(now), endOfYear(now)),
    makePreset('prev_year', '去年', startOfYear(prevYearDate), endOfYear(prevYearDate)),
    makePreset('next_year', '明年', startOfYear(nextYearDate), endOfYear(nextYearDate)),
  ];
}

export function parseDateTimeString(value?: string | null): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed);
  if (match) {
    const [, y, m, d, hh = '00', mm = '00', ss = '00'] = match;
    const parsed = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss), 0);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function getMonthMatrix(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const startDay = first.getDay();
  const leading = startDay === 0 ? 6 : startDay - 1;
  const startDate = new Date(year, month, 1 - leading);
  return Array.from({ length: 42 }, (_, idx) => new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + idx));
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function getTodayStartString(): string {
  return formatLocalDateTime(startOfDay(new Date()));
}

export function getTodayEndString(): string {
  return formatLocalDateTime(endOfDay(new Date()));
}
