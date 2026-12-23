// T04: dự báo luôn có lý do rõ ràng
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildForecast, selectForecastPoints } from '../src/core/forecast.ts';

const MIN = 60_000, H = 3_600_000;
const T0 = Date.UTC(2026, 11, 23, 0, 0);
const pts = (...xs: [number, number][]) => xs.map(([m, f]) => ({ t: T0 + m * MIN, fill: f }));
const base = { awaiting: false, fullPct: 90, periodS: 60 };

test('T04: 2 mẫu -> INSUFFICIENT kèm lý do', () => {
  const f = buildForecast({ ...base, samples: pts([0, 20], [30, 25]), fill: 25, now: T0 + 30 * MIN });
  assert.equal(f.status, 'INSUFFICIENT');
  assert.equal(f.reason, 'Chưa đủ mẫu: cần ít nhất 3 mẫu hợp lệ trải từ 10 phút');
  assert.equal(f.samples, 2);
  assert.equal(f.eta, null);
});

test('T04: 3 mẫu 0/30/60 phút (20,25,30 %) -> 10 %/giờ, còn 6 giờ, eta = t cuối + 6 giờ', () => {
  const now = T0 + 60 * MIN;
  const f = buildForecast({ ...base, samples: pts([0, 20], [30, 25], [60, 30]), fill: 30, now });
  assert.equal(f.status, 'OK');
  assert.equal(f.rate_pct_h, 10);
  assert.equal(f.hours_to_full, 6);
  assert.equal(f.eta, now + 6 * H);
  assert.equal(f.samples, 3);
  assert.equal(f.span_minutes, 60);
  assert.equal(f.since, T0);
});

test('T04: trải dưới 10 phút -> INSUFFICIENT', () => {
  const f = buildForecast({ ...base, samples: pts([0, 20], [4, 21], [9, 22]), fill: 22, now: T0 + 9 * MIN });
  assert.equal(f.status, 'INSUFFICIENT');
  assert.equal(f.span_minutes, 9);
});

test('T04: đạt ngưỡng đầy -> FULL', () => {
  const now = T0 + 60 * MIN;
  const f = buildForecast({ ...base, samples: pts([0, 80], [30, 85], [60, 91]), fill: 91, now });
  assert.equal(f.status, 'FULL');
  assert.equal(f.eta, now);
});

test('T04: mẫu cuối cũ hơn 2 chu kỳ gửi -> STALE', () => {
  const f = buildForecast({ ...base, samples: pts([0, 20], [30, 25], [60, 30]), fill: 30, now: T0 + 60 * MIN + 121_000 });
  assert.equal(f.status, 'STALE');
  assert.equal(f.eta, null);
});

test('T04: mức đầy không tăng (tốc độ <= 0,01) -> FLAT', () => {
  const f = buildForecast({ ...base, samples: pts([0, 30], [30, 30], [60, 30]), fill: 30, now: T0 + 60 * MIN });
  assert.equal(f.status, 'FLAT');
  assert.equal(f.eta, null);
});

test('T04: chờ số đo mới sau thu gom -> AWAITING_READING, không có số liệu', () => {
  const f = buildForecast({ ...base, awaiting: true, samples: [], fill: null, now: T0 });
  assert.equal(f.status, 'AWAITING_READING');
  assert.equal(f.rate_pct_h, null);
});

test('T04: chưa có số đo -> NO_DATA', () => {
  assert.equal(buildForecast({ ...base, samples: [], fill: null, now: T0 }).status, 'NO_DATA');
});

test('T04: mẫu trước lần thu gần nhất bị bỏ ("không dùng lại chuỗi cũ"), cũng như mẫu SUSPECT, nắp mở, quá 24 giờ', () => {
  const now = T0 + 10 * H;
  const s = (m: number, fill: number | null, extra = {}) => ({ t: T0 + m * MIN, fill, quality: 'OK', lid_open: false, ...extra });
  const out = selectForecastPoints([
    s(60, 90), s(120, 5), s(180, 6, { quality: 'SUSPECT' }), s(200, 7, { lid_open: true }), s(210, null), s(240, 8), s(300, 9),
  ], T0 + 100 * MIN, now);
  assert.deepEqual(out.map((p) => p.fill), [5, 8, 9]);
  const old = selectForecastPoints([s(-600, 50), s(10, 51)], null, T0 + 25 * H - 30 * MIN);
  assert.deepEqual(old, []); // cả hai quá 24 giờ
});
