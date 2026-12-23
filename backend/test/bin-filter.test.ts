// T01 (phần dữ liệu): thùng ngoài khuôn viên vẫn có mặt; thiếu toạ độ được đếm riêng; không cắt theo khung nhìn
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterBins, summarizeBins } from '../src/core/bin-filter.ts';
import type { State } from '../src/core/types.ts';

type B = { code: string; area_id: number | null; source: 'REAL' | 'SIMULATED'; state: State; lat: number | null; lng: number | null; open_alerts: string[] };
const hust = { lat: 21.0049, lng: 105.8445 };
const A: B = { code: 'A', area_id: 1, source: 'REAL', state: 'NORMAL', ...hust, open_alerts: [] };
const Bq: B = { code: 'B', area_id: 2, source: 'REAL', state: 'FULL', lat: 21.0285, lng: 105.8542, open_alerts: ['FULL'] }; // Hoàn Kiếm, ngoài HUST
const C: B = { code: 'C', area_id: 1, source: 'SIMULATED', state: 'WARN', ...hust, open_alerts: ['WARN'] };
const D: B = { code: 'D', area_id: null, source: 'REAL', state: 'UNKNOWN', lat: null, lng: null, open_alerts: [] };
const all = [A, Bq, C, D];
const codes = (xs: B[]) => xs.map((b) => b.code);

test('T01: nguồn thật giữ A, B, D (B ngoài HUST không bị loại); mô phỏng chỉ có C; both là tất cả', () => {
  assert.deepEqual(codes(filterBins(all, { source: 'real' })), ['A', 'B', 'D']);
  assert.deepEqual(codes(filterBins(all, { source: 'sim' })), ['C']);
  assert.deepEqual(codes(filterBins(all, { source: 'both' })), ['A', 'B', 'C', 'D']);
  assert.deepEqual(codes(filterBins(all)), ['A', 'B', 'C', 'D']);
});

test('T01: lọc khu vực theo id và "none"; null = toàn Hà Nội', () => {
  assert.deepEqual(codes(filterBins(all, { area: 1 })), ['A', 'C']);
  assert.deepEqual(codes(filterBins(all, { area: 'none' })), ['D']);
  assert.deepEqual(codes(filterBins(all, { area: null })), ['A', 'B', 'C', 'D']);
});

test('T01: trạng thái (needs = FULL hoặc WARN) và thùng thiếu vị trí', () => {
  assert.deepEqual(codes(filterBins(all, { state: ['needs'] })), ['B', 'C']);
  assert.deepEqual(codes(filterBins(all, { state: ['FULL'] })), ['B']);
  assert.deepEqual(codes(filterBins(all, { missingLocation: true })), ['D']);
});

test('T01: tổng quan đếm D vào missing_location, B vào cần thu gom và cảnh báo', () => {
  const real = summarizeBins(filterBins(all, { source: 'real' }));
  assert.equal(real.bins, 3);
  assert.equal(real.needs_collection, 1);
  assert.equal(real.missing_location, 1);
  assert.equal(real.open_alerts, 1);
  const both = summarizeBins(all);
  assert.equal(both.needs_collection, 2);
  assert.equal(both.open_alerts, 2);
});
