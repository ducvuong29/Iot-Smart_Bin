// Tính thống kê CAP-6 từ các dòng sự kiện thu gom đã lọc. Thuần, không CSDL: route chỉ lấy dòng rồi gọi buildSummary.
import type { Heatmap, StatsSummary } from '../../../web/lib/api-types.mts';
import { listDays, type Period, periodInfo, previousPeriod } from './period.ts';
import type { State } from './types.ts';

export type StatEvent = {
  id: number; bin_id: number; collected_at: Date;
  fill_before: number | null;
  source: 'REAL' | 'SIMULATED';
  area_id: number | null; area_name: string | null;   // khu vực lúc thu (bản ghi cũ: khu vực hiện tại)
  snapshot_at: Date | null;
  lat: number | null; lng: number | null;
  prev_at: Date | null;        // lần thu gần nhất TRƯỚC đó của cùng thùng (kể cả trước đầu kỳ)
  first_full_at: Date | null;  // mẫu OK đầu tiên >= ngưỡng đầy trong chu kỳ (sau lần thu trước, trước lần thu này)
  pending_verification: boolean; // chưa có mẫu OK sau lúc thu để xác minh
};
export type StatBin = { id: number; code: string; name: string; state: State; connection: string; rate_pct_h: number | null };
export type FillHour = { hour: number; avg_fill: number; samples: number };

const HOUR_MS = 3_600_000;
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);

const dayFmt = new Map<string, Intl.DateTimeFormat>();
const hourFmt = new Map<string, Intl.DateTimeFormat>();
const fmt = (cache: Map<string, Intl.DateTimeFormat>, tz: string, make: () => Intl.DateTimeFormat) => {
  let f = cache.get(tz);
  if (!f) cache.set(tz, (f = make()));
  return f;
};
export const dayOf = (t: Date | number, tz: string) =>
  fmt(dayFmt, tz, () => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })).format(new Date(t));
export const hourOf = (t: Date | number, tz: string) =>
  Number(fmt(hourFmt, tz, () => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' })).format(new Date(t)));

// Mỗi ngày trong kỳ một dòng, ngày không có lượt = 0 (khác với thiếu số đo)
export function bucketByDay(events: { collected_at: Date }[], period: Period): { day: string; count: number }[] {
  const counts = new Map(listDays(period).map((d) => [d, 0]));
  for (const e of events) {
    const d = dayOf(e.collected_at, period.tz);
    if (counts.has(d)) counts.set(d, counts.get(d)! + 1);
  }
  return [...counts].map(([day, count]) => ({ day, count }));
}

export function bucketByHour(events: { collected_at: Date }[], tz: string): { hour: number; count: number }[] {
  const counts = Array.from({ length: 24 }, () => 0);
  for (const e of events) counts[hourOf(e.collected_at, tz)]++;
  return counts.map((count, hour) => ({ hour, count }));
}

export function bucketByArea(events: { area_id: number | null; area_name: string | null }[]) {
  const m = new Map<number | null, { area_id: number | null; area: string; count: number }>();
  for (const e of events) {
    const row = m.get(e.area_id) ?? { area_id: e.area_id, area: e.area_id === null ? 'Chưa gán khu vực' : (e.area_name ?? `Khu vực ${e.area_id}`), count: 0 };
    row.count++;
    m.set(e.area_id, row);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.area.localeCompare(b.area, 'vi'));
}

// Chỉ tính lượt có số đo trước hợp lệ; samples = 0 thì avg = null (không phải 0)
export function averageFillBefore(events: { fill_before: number | null }[]): { avg: number | null; samples: number } {
  const xs = events.map((e) => e.fill_before).filter((x): x is number => x !== null && Number.isFinite(x));
  const a = avg(xs);
  return { avg: a === null ? null : round1(a), samples: xs.length };
}

// Khoảng giữa hai lần thu liên tiếp của cùng thùng; lượt đầu tiên của thùng (không có lần trước) bị bỏ
export function intervalsHours(events: { collected_at: Date; prev_at: Date | null }[]): { avg: number | null; samples: number } {
  const xs = events.filter((e) => e.prev_at !== null).map((e) => (+e.collected_at - +e.prev_at!) / HOUR_MS).filter((h) => h >= 0);
  const a = avg(xs);
  return { avg: a === null ? null : round2(a), samples: xs.length };
}

// Mốc đầu chu kỳ: mẫu OK đầu tiên >= ngưỡng đầy nằm giữa lần thu trước (loại trừ) và lần thu này (loại trừ). Bản JS của LATERAL trong route.
export function firstFullAt(
  samples: { t: number; fill: number | null; ok: boolean }[], prevAt: number | null, collectedAt: number, fullPct: number,
): number | null {
  let best: number | null = null;
  for (const s of samples) {
    if (!s.ok || s.fill === null || s.fill < fullPct) continue;
    if ((prevAt !== null && s.t <= prevAt) || s.t >= collectedAt) continue;
    if (best === null || s.t < best) best = s.t;
  }
  return best;
}

// Thời gian phản ứng; chu kỳ thiếu mốc (chưa từng ghi nhận đạt đầy) bị bỏ và đếm ở insufficient
export function reactionSummary(events: { collected_at: Date; first_full_at: Date | null }[]) {
  const hours: number[] = [];
  let insufficient = 0;
  for (const e of events) {
    if (e.first_full_at === null || +e.first_full_at > +e.collected_at) { insufficient++; continue; }
    hours.push((+e.collected_at - +e.first_full_at) / HOUR_MS);
  }
  const a = avg(hours);
  return { avg: a === null ? null : round2(a), samples: hours.length, insufficient };
}

export function compareTotals(cur: number, prev: number): { delta_pct: number | null } {
  return { delta_pct: prev === 0 ? null : round1(((cur - prev) / prev) * 100) };
}

// Lớp nhiệt: gom theo toạ độ làm tròn; chỉ lượt có bản ghi vị trí (snapshot) hợp lệ, còn lại tính vào missing_location
export function gridHeat(events: { snapshot_at: Date | null; lat: number | null; lng: number | null }[], decimals = 4) {
  const grid = new Map<string, { lat: number; lng: number; count: number }>();
  let missing = 0;
  const k = 10 ** decimals;
  for (const e of events) {
    if (e.snapshot_at === null || e.lat === null || e.lng === null || !Number.isFinite(e.lat) || !Number.isFinite(e.lng)) { missing++; continue; }
    const lat = Math.round(e.lat * k) / k, lng = Math.round(e.lng * k) / k;
    const key = `${lat},${lng}`;
    const p = grid.get(key) ?? { lat, lng, count: 0 };
    p.count++;
    grid.set(key, p);
  }
  const points = [...grid.values()].sort((a, b) => b.count - a.count || a.lat - b.lat || a.lng - b.lng);
  return { points, total: events.length, missing_location: missing };
}

export function buildHeatmap(events: Parameters<typeof gridHeat>[0], period: Period): Heatmap {
  return { unit: 'lượt thu gom', ...gridHeat(events), period: periodInfo(period) };
}

export function topFast(bins: StatBin[], n = 10) {
  return bins
    .filter((b) => b.rate_pct_h !== null && b.rate_pct_h > 0)
    .sort((a, b) => b.rate_pct_h! - a.rate_pct_h! || a.code.localeCompare(b.code))
    .slice(0, n)
    .map((b) => ({ bin_id: b.id, code: b.code, name: b.name, rate_pct_h: b.rate_pct_h! }));
}

export function stateDistribution(bins: { state: State }[]): Record<State, number> {
  const d: Record<State, number> = { FULL: 0, WARN: 0, NORMAL: 0, UNKNOWN: 0, OFFLINE: 0 };
  for (const b of bins) d[b.state]++;
  return d;
}

export function buildSummary(i: {
  period: Period; events: StatEvent[]; previousEvents: number; bins: StatBin[]; fillByHour: FillHour[];
}): StatsSummary {
  const { period, events } = i;
  const by_source = { REAL: 0, SIMULATED: 0 };
  for (const e of events) by_source[e.source]++;
  return {
    period: periodInfo(period), previous: periodInfo(previousPeriod(period)),
    totals: {
      events: events.length, bins_with_events: new Set(events.map((e) => e.bin_id)).size,
      previous_events: i.previousEvents, ...compareTotals(events.length, i.previousEvents), by_source,
    },
    per_day: bucketByDay(events, period),
    per_hour: bucketByHour(events, period.tz),
    by_area: bucketByArea(events),
    fill_before: averageFillBefore(events),
    interval_h: intervalsHours(events),
    reaction_h: reactionSummary(events),
    online: { online: i.bins.filter((b) => b.connection === 'ONLINE').length, total: i.bins.length },
    fill_by_hour: i.fillByHour,
    top_fast: topFast(i.bins),
    state_distribution: stateDistribution(i.bins),
    data_quality: {
      pending_verification: events.filter((e) => e.pending_verification).length,
      missing_fill_before: events.filter((e) => e.fill_before === null).length,
      legacy_snapshot: events.filter((e) => e.snapshot_at === null).length,
    },
  };
}
