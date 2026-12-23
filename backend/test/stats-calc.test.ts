// T06: số liệu thống kê khớp bộ lọc nhật ký (eventMatches là chuẩn đối chiếu), ranh giới ngày giờ VN, chu kỳ phản ứng.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventMatches, type CollectionFilter, type FilterableEvent } from '../src/core/collection-filter.ts';
import { resolvePeriod } from '../src/core/period.ts';
import {
  averageFillBefore, buildHeatmap, buildSummary, bucketByDay, bucketByHour, compareTotals, firstFullAt, gridHeat,
  intervalsHours, reactionSummary, topFast, type StatEvent,
} from '../src/core/stats-calc.ts';

const TZ = 'Asia/Ho_Chi_Minh';
const NOW = new Date('2026-12-23T05:00:00Z'); // 12:00 ngày 23/12 giờ VN
const HUST = 7;
const at = (iso: string) => new Date(iso);

type Ev = StatEvent & FilterableEvent & { bin_status: string; bin_area_id: number | null; bin_source: 'REAL' | 'SIMULATED' };
let n = 0;
function ev(o: Partial<Ev> & { bin_id: number; collected_at: Date }): Ev {
  const base: Ev = {
    id: ++n, source: 'REAL', area_id: null, area_name: null, snapshot_at: at('2026-12-01T00:00:00Z'), lat: null, lng: null,
    fill_before: 80, prev_at: null, first_full_at: null, pending_verification: false,
    bin_status: 'ACTIVE', bin_area_id: null, bin_source: 'REAL', user_id: null, confirmed_by: null, methods: ['BUTTON'],
    ...o,
  } as Ev;
  base.bin_source = o.bin_source ?? base.source;
  if (o.bin_area_id === undefined) base.bin_area_id = base.area_id;
  return base;
}
const filter = (over: Partial<CollectionFilter> = {}): CollectionFilter => ({
  period: resolvePeriod({ preset: '7d' }, NOW, TZ), area: null, bin: null, actor: null, methods: null, source: 'real', hour: null, ...over,
});
const select = (all: Ev[], f: CollectionFilter) => all.filter((e) => eventMatches(e, f));

// A 1 lượt, B 2 lượt (thật), C 1 lượt mô phỏng
const A = ev({ bin_id: 1, collected_at: at('2026-12-22T03:00:00Z'), area_id: HUST, area_name: 'HUST' });
const B1 = ev({ bin_id: 2, collected_at: at('2026-12-21T03:00:00Z') });
const B2 = ev({ bin_id: 2, collected_at: at('2026-12-22T09:00:00Z'), prev_at: B1.collected_at });
const C = ev({ bin_id: 3, collected_at: at('2026-12-22T04:00:00Z'), source: 'SIMULATED' });
const ALL = [A, B1, B2, C];
const summary = (events: Ev[], f = filter(), prev = 0) =>
  buildSummary({ period: f.period, events, previousEvents: prev, bins: [], fillByHour: [] });

test('T06: tổng thật = 3, mô phỏng không lẫn vào', () => {
  const s = summary(select(ALL, filter()));
  assert.equal(s.totals.events, 3);
  assert.deepEqual(s.totals.by_source, { REAL: 3, SIMULATED: 0 });
  assert.equal(s.totals.bins_with_events, 2);
  const sim = summary(select(ALL, filter({ source: 'sim' })));
  assert.equal(sim.totals.events, 1);
  const both = summary(select(ALL, filter({ source: 'both' })));
  assert.deepEqual([both.totals.events, both.totals.by_source], [4, { REAL: 3, SIMULATED: 1 }]);
});

test('T06: lọc khu vực HUST chỉ còn 1 lượt, tổng theo ngày khớp tổng', () => {
  const f = filter({ area: HUST });
  const s = summary(select(ALL, f), f);
  assert.equal(s.totals.events, 1);
  assert.equal(s.per_day.reduce((x, d) => x + d.count, 0), 1);
  assert.deepEqual(s.by_area, [{ area_id: HUST, area: 'HUST', count: 1 }]);
});

test('T06: per_day[D].count bằng số lượt khớp bộ lọc của ngày D (chuẩn drill-down)', () => {
  const f = filter();
  const rows = select(ALL, f);
  for (const d of summary(rows, f).per_day) {
    const one = filter({ period: resolvePeriod({ preset: 'custom', from: d.day, to: d.day }, NOW, TZ) });
    assert.equal(d.count, select(ALL, one).length, d.day);
  }
});

test('T06: ranh giới nửa đêm giờ VN', () => {
  const p = resolvePeriod({ preset: 'custom', from: '2026-12-22', to: '2026-12-23' }, NOW, TZ);
  const e = [
    { collected_at: at('2026-12-22T16:59:59.999Z') }, // 23:59:59.999 ngày 22
    { collected_at: at('2026-12-22T17:00:00.000Z') }, // 00:00 ngày 23
  ];
  assert.deepEqual(bucketByDay(e, p), [{ day: '2026-12-22', count: 1 }, { day: '2026-12-23', count: 1 }]);
  const h = bucketByHour(e, TZ);
  assert.equal(h[23].count, 1);
  assert.equal(h[0].count, 1);
  assert.equal(h.length, 24);
});

test('T06: kỳ rỗng giữ ngày = 0 và trung bình null, không phải 0', () => {
  const s = summary([], filter({ period: resolvePeriod({ preset: 'today' }, NOW, TZ) }));
  assert.equal(s.totals.events, 0);
  assert.deepEqual(s.per_day, [{ day: '2026-12-23', count: 0 }]);
  assert.deepEqual(s.fill_before, { avg: null, samples: 0 });
  assert.deepEqual(s.interval_h, { avg: null, samples: 0 });
  assert.deepEqual(s.reaction_h, { avg: null, samples: 0, insufficient: 0 });
  assert.equal(s.totals.delta_pct, null);
});

test('mức đầy trước thu gom: có lượt nhưng thiếu số đo khác kỳ rỗng', () => {
  assert.deepEqual(averageFillBefore([{ fill_before: null }, { fill_before: null }]), { avg: null, samples: 0 });
  assert.deepEqual(averageFillBefore([{ fill_before: 80 }, { fill_before: 91 }, { fill_before: null }]), { avg: 85.5, samples: 2 });
  const s = summary([ev({ bin_id: 9, collected_at: at('2026-12-22T03:00:00Z'), fill_before: null })]);
  assert.equal(s.totals.events, 1);
  assert.equal(s.data_quality.missing_fill_before, 1);
  assert.equal(s.fill_before.avg, null);
});

test('khoảng giữa hai lượt: tính cả lượt liền trước đầu kỳ, bỏ lượt đầu tiên của thùng', () => {
  const r = intervalsHours([
    { collected_at: at('2026-12-22T00:00:00Z'), prev_at: at('2026-12-21T12:00:00Z') }, // 12 h, lượt trước nằm ngoài kỳ
    { collected_at: at('2026-12-22T06:00:00Z'), prev_at: at('2026-12-22T00:00:00Z') }, // 6 h
    { collected_at: at('2026-12-22T07:00:00Z'), prev_at: null },
  ]);
  assert.deepEqual(r, { avg: 9, samples: 2 });
});

test('thời gian phản ứng: bỏ chu kỳ thiếu mốc và đếm insufficient', () => {
  const r = reactionSummary([
    { collected_at: at('2026-12-22T10:00:00Z'), first_full_at: at('2026-12-22T08:00:00Z') }, // 2 h
    { collected_at: at('2026-12-22T12:00:00Z'), first_full_at: at('2026-12-22T11:00:00Z') }, // 1 h
    { collected_at: at('2026-12-22T14:00:00Z'), first_full_at: null },
  ]);
  assert.deepEqual(r, { avg: 1.5, samples: 2, insufficient: 1 });
  assert.deepEqual(reactionSummary([{ collected_at: at('2026-12-22T14:00:00Z'), first_full_at: null }]), { avg: null, samples: 0, insufficient: 1 });
});

test('firstFullAt: mốc đầu chu kỳ, bỏ mẫu trước lần thu trước, mẫu SUSPECT, mẫu dưới ngưỡng', () => {
  const s = (t: number, fill: number | null, ok = true) => ({ t, fill, ok });
  const samples = [s(1, 99), s(5, 85), s(6, 95, false), s(7, 90), s(8, 97), s(12, 99)];
  assert.equal(firstFullAt(samples, 3, 10, 90), 7);          // mẫu t=1 thuộc chu kỳ trước, t=6 là SUSPECT
  assert.equal(firstFullAt(samples, 3, 7, 90), null);         // t=7 trùng lúc thu: chưa tính
  assert.equal(firstFullAt(samples, null, 10, 90), 1);        // thùng chưa từng thu: lấy từ đầu
  assert.equal(firstFullAt([s(4, null), s(5, 50)], 3, 10, 90), null);
});

test('so sánh kỳ trước: delta_pct null khi kỳ trước = 0', () => {
  assert.equal(compareTotals(5, 0).delta_pct, null);
  assert.equal(compareTotals(6, 4).delta_pct, 50);
  assert.equal(compareTotals(0, 4).delta_pct, -100);
  const s = summary(select(ALL, filter()), filter(), 2);
  assert.equal(s.totals.previous_events, 2);
  assert.equal(s.totals.delta_pct, 50);
  assert.equal(s.previous.days, s.period.days);
});

test('bản đồ nhiệt: gom theo toạ độ làm tròn, đếm lượt thiếu vị trí', () => {
  const snap = at('2026-12-22T00:00:00Z');
  const h = gridHeat([
    { snapshot_at: snap, lat: 21.00501, lng: 105.8451 },
    { snapshot_at: snap, lat: 21.00504, lng: 105.84512 },
    { snapshot_at: snap, lat: 21.1, lng: 105.9 },
    { snapshot_at: null, lat: 21.0, lng: 105.8 },   // bản ghi cũ
    { snapshot_at: snap, lat: null, lng: null },
  ]);
  assert.equal(h.total, 5);
  assert.equal(h.missing_location, 2);
  assert.deepEqual(h.points[0], { lat: 21.005, lng: 105.8451, count: 2 });
  assert.equal(h.points.length, 2);
  const m = buildHeatmap([], filter().period);
  assert.equal(m.unit, 'lượt thu gom');
  assert.deepEqual([m.total, m.points.length], [0, 0]);
});

test('top 10 thùng đầy nhanh và phân bố trạng thái, online trên tổng thùng đang chạy', () => {
  const bins = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, code: `B${i + 1}`, name: `T${i + 1}`, state: (i === 0 ? 'FULL' : i === 1 ? 'OFFLINE' : 'NORMAL') as 'FULL' | 'OFFLINE' | 'NORMAL',
    connection: i === 1 ? 'OFFLINE' : 'ONLINE', rate_pct_h: i === 11 ? null : i === 10 ? 0 : i + 1,
  }));
  const top = topFast(bins);
  assert.equal(top.length, 10);
  assert.deepEqual(top.slice(0, 2).map((t) => t.code), ['B10', 'B9']);
  const s = buildSummary({ period: filter().period, events: [], previousEvents: 0, bins, fillByHour: [] });
  assert.deepEqual(s.online, { online: 11, total: 12 });
  assert.deepEqual(s.state_distribution, { FULL: 1, WARN: 0, NORMAL: 10, UNKNOWN: 0, OFFLINE: 1 });
});
