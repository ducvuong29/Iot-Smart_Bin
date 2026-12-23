import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FilterError, listDays, previousPeriod, resolvePeriod, zonedMidnight } from '../src/core/period.ts';

const TZ = 'Asia/Ho_Chi_Minh';
// 2026-12-23 10:00 giờ VN = 03:00Z
const now = new Date('2026-12-23T03:00:00Z');

test('zonedMidnight: 0 giờ VN = 17:00Z hôm trước', () => {
  assert.equal(zonedMidnight('2026-12-23', TZ).toISOString(), '2026-12-22T17:00:00.000Z');
});

test('các mốc today / yesterday / 7d / 30d là nửa mở [đầu ngày đầu, đầu ngày sau ngày cuối)', () => {
  const today = resolvePeriod({ preset: 'today' }, now, TZ);
  assert.equal(today.start.toISOString(), '2026-12-22T17:00:00.000Z');
  assert.equal(today.end.toISOString(), '2026-12-23T17:00:00.000Z');
  assert.equal(today.days, 1);
  const y = resolvePeriod({ preset: 'yesterday' }, now, TZ);
  assert.equal(y.first_day, '2026-12-22');
  assert.equal(+y.end, +today.start);
  const w = resolvePeriod({ preset: '7d' }, now, TZ);
  assert.deepEqual([w.first_day, w.last_day, w.days], ['2026-12-17', '2026-12-23', 7]);
  const m = resolvePeriod({ preset: '30d' }, now, TZ);
  assert.deepEqual([m.first_day, m.last_day, m.days], ['2026-11-24', '2026-12-23', 30]);
});

test('ranh giới nửa đêm: 23:59:59.999 thuộc ngày D, 00:00:00.000 thuộc ngày D+1', () => {
  const p = resolvePeriod({ preset: 'custom', from: '2026-12-23', to: '2026-12-23' }, now, TZ);
  const lastMs = new Date('2026-12-23T16:59:59.999Z'); // 23:59:59.999 VN
  const nextDay = new Date('2026-12-23T17:00:00.000Z'); // 00:00 VN ngày 24
  assert.ok(lastMs >= p.start && lastMs < p.end);
  assert.ok(!(nextDay >= p.start && nextDay < p.end));
  // "hôm nay" tính theo giờ VN dù UTC vẫn là hôm qua
  const lateNight = new Date('2026-12-23T18:00:00Z'); // 01:00 ngày 24 VN
  assert.equal(resolvePeriod({ preset: 'today' }, lateNight, TZ).first_day, '2026-12-24');
});

test('custom: ngày kết thúc bao gồm, tối đa 366 ngày, from <= to', () => {
  const p = resolvePeriod({ from: '2026-12-01', to: '2026-12-03' }, now, TZ);
  assert.equal(p.days, 3);
  assert.equal(p.end.toISOString(), '2026-12-03T17:00:00.000Z');
  assert.equal(resolvePeriod({ preset: 'custom', from: '2025-12-23', to: '2026-12-23' }, now, TZ).days, 366);
  assert.throws(() => resolvePeriod({ preset: 'custom', from: '2025-12-22', to: '2026-12-23' }, now, TZ), FilterError);
  assert.throws(() => resolvePeriod({ preset: 'custom', from: '2026-12-05', to: '2026-12-01' }, now, TZ), FilterError);
  assert.throws(() => resolvePeriod({ preset: 'custom', from: '2026-02-30', to: '2026-03-01' }, now, TZ), FilterError);
  assert.throws(() => resolvePeriod({ preset: 'custom', from: '2026-12-01' }, now, TZ), FilterError);
  assert.throws(() => resolvePeriod({ preset: 'bogus' }, now, TZ), FilterError);
});

test('kỳ trước: cùng độ dài, liền sát trước kỳ hiện tại', () => {
  const p = resolvePeriod({ preset: '7d' }, now, TZ);
  const prev = previousPeriod(p);
  assert.equal(prev.days, 7);
  assert.equal(+prev.end, +p.start);
  assert.deepEqual([prev.first_day, prev.last_day], ['2026-12-10', '2026-12-16']);
});

test('listDays liệt kê đủ từng ngày', () => {
  const p = resolvePeriod({ preset: 'custom', from: '2026-12-30', to: '2027-01-02' }, now, TZ);
  assert.deepEqual(listDays(p, TZ), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});
