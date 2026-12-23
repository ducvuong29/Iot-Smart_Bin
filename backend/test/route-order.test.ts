import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOrder, partitionReachable, smartOrder, splitStops, urgency, urgentOrder } from '../src/core/route-order.ts';
import { bestOrder } from '../src/route.ts';

const NOW = 1_700_000_000_000, H = 3_600_000;

test('urgency: trong [0,1], thiếu thành phần tính 0', () => {
  assert.equal(urgency({}, NOW), 0);
  assert.equal(urgency({ fill_pct: 100, full_since: NOW - 30 * H, eta: NOW }, NOW), 1);
  assert.ok(Math.abs(urgency({ fill_pct: 50 }, NOW) - 0.25) < 1e-9);
});

test('urgentOrder: ĐẦY lâu nhất trước, rồi SẮP ĐẦY theo eta, rồi còn lại; hoà theo id', () => {
  const bins = [
    { index: 1, id: 10, state: 'NORMAL', fill_pct: 10 },
    { index: 2, id: 11, state: 'WARN', eta: NOW + 5 * H, fill_pct: 80 },
    { index: 3, id: 12, state: 'FULL', full_since: NOW - H, fill_pct: 100 },
    { index: 4, id: 13, state: 'FULL', full_since: NOW - 9 * H, fill_pct: 100 },
    { index: 5, id: 14, state: 'WARN', eta: NOW + H, fill_pct: 80 },
    { index: 6, id: 15, state: 'FULL', full_since: null, fill_pct: 100 },
  ];
  assert.deepEqual(urgentOrder(bins, NOW), [4, 3, 6, 5, 2, 1]);
});

test('evaluateOrder: quãng đường, thời điểm tới và chỉ số các thùng đầy', () => {
  const M = [[0, 1, 2, 9], [1, 0, 1, 9], [2, 1, 0, 3], [9, 9, 3, 0]];
  const e = evaluateOrder(M, [1, 2], [0, 0, 1, 0], [2]);
  assert.deepEqual(e.arrival, [1, 2]); assert.equal(e.distance, 5);
  assert.equal(e.weighted, 1 + 2 * 5 + 0.25 * 5);
  assert.equal(e.avgFull, 2); assert.equal(e.maxFull, 2);
  assert.equal(evaluateOrder(M, [1, 2], [0, 0, 0, 0]).avgFull, null);
});

test('smartOrder: đủ mọi điểm một lần; thùng khẩn cấp xa vẫn được kéo lên sớm; không tệ hơn seed', () => {
  const n = 6, size = n + 2;
  const pos = [0, 1, 2, 3, 4, 5, 6, 7]; // trên một đường thẳng, điểm cuối ở xa
  const M = pos.map((a) => pos.map((b) => Math.abs(a - b)));
  const urg = [0, 0, 0, 0, 0, 0, 1, 0]; // thùng ở vị trí 6 rất khẩn
  const seed = [1, 2, 3, 4, 5, 6];
  const o = smartOrder(M, urg, { budgetMs: 50, seeds: [seed] });
  assert.deepEqual([...o].sort(), [1, 2, 3, 4, 5, 6]); assert.equal(size, M.length);
  assert.ok(evaluateOrder(M, o, urg).weighted <= evaluateOrder(M, seed, urg).weighted);
  assert.deepEqual(smartOrder(M.slice(0, 3).map((r) => r.slice(0, 3)), [0, 0, 0]), [1]);
});

test('partitionReachable: null từ điểm đầu hoặc tới đích -> UNREACHABLE', () => {
  const M: (number | null)[][] = [[0, 1, null, 1, 5], [1, 0, 1, 1, 1], [1, 1, 0, 1, 1], [1, 1, 1, 0, null], [1, 1, 1, 1, 0]];
  const r = partitionReachable(M);
  assert.deepEqual(r.usable, [1]); assert.deepEqual(r.unreachable, [{ index: 2, reason: 'UNREACHABLE' }, { index: 3, reason: 'UNREACHABLE' }]);
});

test('splitStops: nhóm <= max, gom điểm gần nhau, phủ đủ mỗi id một lần', () => {
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  const pos = ids.map((i) => ({ lat: 21 + (i % 2) * 1, lng: 105 + i * 0.0001 }));
  const chunks = splitStops(ids, pos, 98);
  assert.equal(chunks.length, 3);
  assert.ok(chunks.every((c) => c.length <= 98));
  assert.deepEqual(chunks.flat().sort((a, b) => a - b), ids);
  assert.deepEqual(splitStops([1, 2], pos, 98), [[1, 2]]);
  assert.deepEqual(splitStops([], [], 98), []);
});

test('bestOrder: tham số searchMs được tôn trọng', () => {
  const M = Array.from({ length: 20 }, (_, i) => Array.from({ length: 20 }, (_, j) => (i === j ? 0 : Math.abs(i - j))));
  const t = Date.now();
  const r = bestOrder(M, 15, 20);
  assert.equal(r.exact, false); assert.ok(Date.now() - t < 300);
});
