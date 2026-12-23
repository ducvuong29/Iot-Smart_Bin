import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { binUpdate, newBin } from '../src/api.ts';
import { planTrip } from '../src/core/route-plan.ts';
import type { Router } from '../src/core/route-plan.ts';

const full = {
  code: 'B-1', name: 'Thùng', lat: 21.005, lng: 105.844, height_cm: 50, full_dist_cm: 5, warn_pct: 60, full_pct: 90,
  period_s: 60, source: 'REAL' as const,
};

test('P-1/C-10: chỉ có vĩ độ hoặc chỉ có kinh độ -> 400 thông điệp tiếng Việt, cả hai null hoặc cả hai có thì hợp lệ', () => {
  for (const schema of [newBin, binUpdate]) {
    for (const bad of [{ lat: 21.005, lng: null }, { lat: null, lng: 105.844 }]) {
      const r = schema.safeParse({ ...full, ...bad });
      assert.equal(r.success, false);
      assert.equal(!r.success && r.error.issues[0].message, 'Cần nhập đủ cả vĩ độ và kinh độ');
    }
    assert.equal(schema.safeParse({ ...full, lat: null, lng: null }).success, true);
    assert.equal(schema.safeParse(full).success, true);
  }
});

test('C-9: location_accuracy_m và cờ xác nhận được nhận, độ chính xác âm bị từ chối', () => {
  assert.equal(newBin.safeParse({ ...full, location_accuracy_m: 12.5, location_confirmed: true, acknowledge_warnings: true }).success, true);
  assert.equal(newBin.safeParse({ ...full, location_accuracy_m: -1 }).success, false);
});

test('P-1: schema.sql chuẩn hoá nửa cặp toạ độ TRƯỚC khi thêm ràng buộc bins_latlng_check (NOT VALID)', () => {
  const sql = readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8');
  const fix = sql.indexOf('UPDATE bins SET lat = NULL, lng = NULL WHERE (lat IS NULL) <> (lng IS NULL)');
  const add = sql.indexOf('ADD CONSTRAINT bins_latlng_check');
  assert.ok(fix >= 0 && add > fix);
  assert.match(sql.slice(add, add + 200), /NOT VALID/);
});

test('S-19: ô ma trận thiếu đường bị thay bằng phạt -> không còn EXACT và có cảnh báo', async () => {
  const router: Router = {
    table: async (pts) => pts.map((_, i) => pts.map((_, j) => (i === j ? 0 : i === 1 && j === 2 ? null : 100))),
    route: async (pts) => {
      const legs = pts.slice(1).map(() => ({ distance: 100, duration: 10 }));
      return { distance: legs.length * 100, duration: legs.length * 10, legs, geometry: pts.map((p) => [p.lat, p.lng] as [number, number]) };
    },
  };
  const stops = [1, 2].map((id) => ({ id, code: `B${id}`, name: `T${id}`, lat: 21 + id * 0.001, lng: 105.8 }));
  const p = await planTrip(router, { start: { lat: 21, lng: 105.8 }, end: { lat: 21.1, lng: 105.9 }, stops, mode: 'shortest', vehicle: 'car', env: {}, now: 0, searchMs: 20 });
  assert.equal(p.exact, false);
  assert.equal(p.optimality, 'HEURISTIC');
  assert.ok(p.warnings.some((w) => w.includes('phạt')));
});
