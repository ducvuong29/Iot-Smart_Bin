// Khoảng thời gian theo ngày giờ Việt Nam: [0 giờ ngày đầu, 0 giờ ngày sau ngày cuối). Thuần, không CSDL.

export class FilterError extends Error {
  status = 400;
}

export type PresetName = 'today' | 'yesterday' | '7d' | '30d' | 'custom';
export type Period = { start: Date; end: Date; tz: string; first_day: string; last_day: string; days: number };
export const MAX_PERIOD_DAYS = 366;
export const DEFAULT_PRESET: PresetName = '7d';

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Độ lệch (ms) của múi giờ tz tại thời điểm t: giờ địa phương - UTC
function offsetMs(t: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(t));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return local - Math.floor(t / 1000) * 1000;
}

function parseDay(day: string): [number, number, number] {
  const m = DAY_RE.exec(day);
  if (!m) throw new FilterError(`Ngày không hợp lệ: ${day} (định dạng YYYY-MM-DD)`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new FilterError(`Ngày không hợp lệ: ${day}`);
  }
  return [y, mo, d];
}

// 0 giờ của ngày `day` (YYYY-MM-DD) theo múi giờ tz, trả về đúng thời điểm UTC
export function zonedMidnight(day: string, tz: string): Date {
  const [y, mo, d] = parseDay(day);
  const utc = Date.UTC(y, mo - 1, d);
  let t = utc - offsetMs(utc, tz);
  t = utc - offsetMs(t, tz); // tính lại ở thời điểm vừa tìm được (múi giờ có giờ mùa hè)
  return new Date(t);
}

export function localDay(at: Date | number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

export function addDays(day: string, n: number): string {
  const [y, mo, d] = parseDay(day);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

const dayDiff = (a: string, b: string) => {
  const [ya, ma, da] = parseDay(a);
  const [yb, mb, db] = parseDay(b);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
};

function periodOf(first: string, last: string, tz: string): Period {
  return {
    start: zonedMidnight(first, tz), end: zonedMidnight(addDays(last, 1), tz),
    tz, first_day: first, last_day: last, days: dayDiff(first, last) + 1,
  };
}

export function resolvePeriod(q: { preset?: string; from?: string; to?: string }, now: Date, tz: string): Period {
  const preset = q.preset ?? (q.from || q.to ? 'custom' : DEFAULT_PRESET);
  const today = localDay(now, tz);
  switch (preset) {
    case 'today': return periodOf(today, today, tz);
    case 'yesterday': return periodOf(addDays(today, -1), addDays(today, -1), tz);
    case '7d': return periodOf(addDays(today, -6), today, tz);
    case '30d': return periodOf(addDays(today, -29), today, tz);
    case 'custom': {
      if (!q.from || !q.to) throw new FilterError('Khoảng tùy chọn cần cả ngày bắt đầu và ngày kết thúc');
      parseDay(q.from);
      parseDay(q.to);
      if (q.from > q.to) throw new FilterError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
      if (dayDiff(q.from, q.to) + 1 > MAX_PERIOD_DAYS) throw new FilterError(`Khoảng thời gian tối đa ${MAX_PERIOD_DAYS} ngày`);
      return periodOf(q.from, q.to, tz);
    }
    default: throw new FilterError('Khoảng thời gian không hợp lệ');
  }
}

// Kỳ liền trước, cùng số ngày
export function previousPeriod(p: Period): Period {
  return periodOf(addDays(p.first_day, -p.days), addDays(p.first_day, -1), p.tz);
}

export function listDays(p: Period, _tz: string = p.tz): string[] {
  return Array.from({ length: p.days }, (_, i) => addDays(p.first_day, i));
}

export const periodInfo = (p: Period) => ({
  start: p.start.toISOString(), end: p.end.toISOString(), tz: p.tz, first_day: p.first_day, last_day: p.last_day, days: p.days,
});
