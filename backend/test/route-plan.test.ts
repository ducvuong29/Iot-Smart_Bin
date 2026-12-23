import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlanFailure, planTrip, routeProfiles } from '../src/core/route-plan.ts';
import type { PlanInput, PlanStop, Router } from '../src/core/route-plan.ts';
import { handlePlan } from '../src/routes/route.ts';
import type { LatLng, Vehicle } from '../src/core/types.ts';

const dist = (a: LatLng, b: LatLng) => Math.round(Math.hypot(a.lat - b.lat, a.lng - b.lng) * 111_000);
type Fake = Router & { calls: { fn: string; profile: Vehicle }[] };
function fakeRouter(opts: { nullFor?: (p: LatLng) => boolean; failTable?: boolean; failRoute?: boolean } = {}): Fake {
  const calls: Fake['calls'] = [];
  return {
    calls,
    async table(points, profile) {
      calls.push({ fn: 'table', profile });
      if (opts.failTable) throw new Error('timeout');
      return points.map((a, i) => points.map((b, j) => (i === j ? 0 : opts.nullFor?.(b) && i === 0 ? null : dist(a, b))));
    },
    async route(points, profile) {
      calls.push({ fn: 'route', profile });
      if (opts.failRoute) throw new Error('boom');
      const legs = points.slice(1).map((p, i) => ({ distance: dist(points[i], p), duration: dist(points[i], p) / 5 }));
      return { distance: legs.reduce((s, l) => s + l.distance, 0), duration: legs.reduce((s, l) => s + l.duration, 0), legs, geometry: points.map((p) => [p.lat, p.lng] as [number, number]) };
    },
  };
}
const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const mkStops = (n: number, seed = 1, extra: (i: number) => Partial<PlanStop> = () => ({})): PlanStop[] => {
  const r = seeded(seed);
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, code: `B${i + 1}`, name: `Thùng ${i + 1}`, lat: 21 + r() * 0.05, lng: 105.8 + r() * 0.05, ...extra(i) }));
};
const base = (stops: PlanStop[], over: Partial<PlanInput> = {}): PlanInput => ({
  start: { lat: 21.0, lng: 105.8 }, end: { lat: 21.2, lng: 105.9 }, stops, mode: 'shortest', vehicle: 'car', env: {}, now: 1_700_000_000_000, searchMs: 30, ...over,
});
const plan = (stops: PlanStop[], over: Partial<PlanInput> = {}, router = fakeRouter()) => planTrip(router, base(stops, over));
const failure = async (p: Promise<unknown>) => { try { await p; } catch (e) { assert.ok(e instanceof PlanFailure); return e; } assert.fail('không ném PlanFailure'); };
const once = (xs: number[], ids: number[]) => assert.deepEqual([...xs].sort((a, b) => a - b), [...ids].sort((a, b) => a - b));

test('T07: thùng A và B khác khu vực, điểm cuối ngoài khuôn viên: cả hai đúng một lần', async () => {
  const stops: PlanStop[] = [
    { id: 1, code: 'A', name: 'A', lat: 21.0049, lng: 105.8445 }, { id: 2, code: 'B', name: 'B', lat: 21.03, lng: 105.85 },
  ];
  const p = await plan(stops, { end: { lat: 21.1, lng: 105.95 } });
  once(p.order, [1, 2]);
  assert.equal(p.unreachable.length, 0);
  assert.equal(p.mode, 'shortest');
  assert.equal(p.legs.length, 3);
  assert.ok(p.distance_m > 0 && p.duration_s > 0 && p.path.length === 4);
});

test('T07: thùng D không có toạ độ -> lý do NO_COORDINATES, tuyến vẫn tính cho phần còn lại', async () => {
  const stops = [...mkStops(3), { id: 9, code: 'D', name: 'D', lat: null, lng: null }];
  const p = await plan(stops);
  once(p.order, [1, 2, 3]);
  assert.deepEqual(p.unreachable.map((u) => [u.bin_id, u.reason]), [[9, 'NO_COORDINATES']]);
  assert.ok(p.unreachable[0].message.length > 0 && p.warnings.length > 0);
});

test('T07: toàn thùng thiếu toạ độ -> NO_STOPS', async () => {
  const e = await failure(plan([{ id: 1, code: 'D', name: 'D', lat: null, lng: null }]));
  assert.equal(e.payload.code, 'NO_STOPS');
});

test('T07: dòng null của OSRM -> UNREACHABLE kèm thông điệp, các thùng khác vẫn được lập tuyến', async () => {
  const stops = mkStops(4);
  const target = stops[1];
  const p = await plan(stops, {}, fakeRouter({ nullFor: (pt) => pt.lat === target.lat }));
  once(p.order, [1, 3, 4]);
  assert.deepEqual(p.unreachable.map((u) => [u.bin_id, u.reason]), [[2, 'UNREACHABLE']]);
});

test('T07: 15 điểm trung gian -> EXACT; 16 -> HEURISTIC, không gắn nhãn exact, đủ 16 thùng một lần', async () => {
  const p15 = await plan(mkStops(15));
  assert.equal(p15.optimality, 'EXACT'); assert.equal(p15.exact, true);
  once(p15.order, Array.from({ length: 15 }, (_, i) => i + 1));
  const p16 = await plan(mkStops(16));
  assert.equal(p16.optimality, 'HEURISTIC'); assert.equal(p16.exact, false);
  once(p16.order, Array.from({ length: 16 }, (_, i) => i + 1));
  assert.ok(p16.warnings.some((w) => w.includes('gần tối ưu')));
});

test('T07: 98 thùng được lập tuyến; 99 -> TOO_MANY_STOPS kèm suggested_chunks <= 98 phủ đủ một lần', async () => {
  const p98 = await plan(mkStops(98));
  once(p98.order, Array.from({ length: 98 }, (_, i) => i + 1));
  const router = fakeRouter();
  const e = await failure(plan(mkStops(99), {}, router));
  assert.equal(e.payload.code, 'TOO_MANY_STOPS');
  assert.equal(e.status, 400);
  const chunks = e.payload.suggested_chunks!;
  assert.ok(chunks.length >= 2 && chunks.every((c) => c.length <= 98));
  once(chunks.flat(), Array.from({ length: 99 }, (_, i) => i + 1));
  assert.equal(router.calls.length, 0);
});

test('T07: router lỗi -> ROUTER_UNAVAILABLE retryable (bảng và đường)', async () => {
  for (const o of [{ failTable: true }, { failRoute: true }]) {
    const e = await failure(plan(mkStops(3), {}, fakeRouter(o)));
    assert.equal(e.payload.code, 'ROUTER_UNAVAILABLE'); assert.equal(e.payload.retryable, true); assert.equal(e.status, 502);
    assert.match(e.payload.error, /thử lại/);
  }
});

test('T07: đi bộ khi chưa cấu hình -> VEHICLE_UNAVAILABLE, không gọi router; có cấu hình -> nhãn Đi bộ, chỉ gọi profile walk', async () => {
  const router = fakeRouter();
  const e = await failure(plan(mkStops(3), { vehicle: 'walk' }, router));
  assert.equal(e.payload.code, 'VEHICLE_UNAVAILABLE'); assert.equal(router.calls.length, 0);
  assert.equal((await failure(plan(mkStops(3), { vehicle: 'cart', env: { OSRM_FOOT_URL: 'http://x' } }, router))).payload.code, 'VEHICLE_UNAVAILABLE');
  const p = await plan(mkStops(3), { vehicle: 'walk', env: { OSRM_FOOT_URL: 'http://foot' } }, router);
  assert.equal(p.vehicle, 'walk'); assert.equal(p.vehicle_label, 'Đi bộ');
  assert.ok(router.calls.length > 0 && router.calls.every((c) => c.profile === 'walk'));
});

test('routeProfiles: chỉ ô tô khả dụng mặc định', () => {
  assert.deepEqual(routeProfiles({}).map((v) => [v.id, v.available]), [['car', true], ['walk', false], ['cart', false]]);
  assert.deepEqual(routeProfiles({ OSRM_CART_URL: ' ' }).map((v) => v.available), [true, false, false]);
  assert.equal(routeProfiles({ OSRM_CART_URL: 'http://c' })[2].available, true);
});

test('chế độ khẩn cấp: đầy lâu nhất lên đầu, mỗi thùng đúng một lần, không tối ưu', async () => {
  const now = 1_700_000_000_000, h = 3_600_000;
  const stops = mkStops(6, 3, (i) => ({
    state: i === 0 ? 'NORMAL' : i === 5 ? 'WARN' : 'FULL', fill_pct: 100 - i, full_since: i >= 1 && i <= 4 ? now - (i === 3 ? 20 : i) * h : null, eta: i === 5 ? now + h : null,
  }));
  const p = await plan(stops, { mode: 'urgent', now });
  assert.deepEqual(p.order, [4, 5, 3, 2, 6, 1]); // 4 đầy 20h, 5 đầy 4h... id=5 (i=4) 4h, id=3 (i=2) 2h, id=2 1h; rồi WARN, rồi thường
  assert.equal(p.optimality, 'NOT_OPTIMIZED'); assert.equal(p.exact, false);
});

test('chế độ thông minh: giữ thùng thiếu dự báo, không bao giờ mặc định, so sánh cùng tập', async () => {
  const now = 1_700_000_000_000;
  const stops = mkStops(8, 5, (i) => ({ state: i < 3 ? 'FULL' : 'NORMAL', fill_pct: i < 3 ? 100 : null, full_since: i < 3 ? now - (i + 1) * 3_600_000 : null, eta: null }));
  const p = await plan(stops, { mode: 'smart', now, compare: true });
  once(p.order, stops.map((s) => s.id)); // thùng thiếu eta/fill vẫn có mặt
  assert.equal(p.optimality, 'NOT_OPTIMIZED');
  assert.deepEqual(p.compare!.map((m) => m.mode), ['shortest', 'urgent', 'smart']);
  for (const m of p.compare!) once(m.order, stops.map((s) => s.id));
  assert.deepEqual(p.compare!.find((m) => m.mode === 'smart')!.order, p.order);
  const sh = p.compare![0], sm = p.compare![2];
  assert.ok(sh.distance_m <= sm.distance_m + 1e-6);
  assert.ok(sh.avg_arrival_full_s !== null && sm.avg_arrival_full_s !== null);
  const d = await plan(stops, { now }); // mặc định của planTrip khi gọi qua handler là shortest
  assert.equal(d.mode, 'shortest'); assert.equal(d.compare, null);
});

test('thuộc tính (<= 8 thùng): shortest ngắn nhất, smart có điểm có trọng số không tệ hơn shortest', async () => {
  const now = 1_700_000_000_000;
  for (let seed = 1; seed <= 6; seed++) {
    const stops = mkStops(8, seed, (i) => ({ state: i % 3 === 0 ? 'FULL' : 'WARN', fill_pct: 60 + i * 5, full_since: i % 3 === 0 ? now - i * 3_600_000 : null }));
    const p = await plan(stops, { mode: 'smart', compare: true, now });
    const [sh, ur, sm] = p.compare!;
    assert.ok(sh.distance_m <= ur.distance_m + 1e-6 && sh.distance_m <= sm.distance_m + 1e-6);
    // chỉ số có trọng số cùng công thức với smartOrder: dựa trên đường cộng dồn
    const w = (m: typeof sh) => {
      let t = 0, prev = { lat: 21.0, lng: 105.8 }, acc = 0;
      for (const id of m.order) { const s = stops.find((x) => x.id === id)!; t += dist(prev, s as LatLng); const u = (s.fill_pct ?? 0) / 200 + (s.full_since ? Math.min((now - +s.full_since) / 3_600_000, 24) / 80 : 0); acc += t * (1 + 4 * u); prev = s as LatLng; }
      return acc + 0.25 * m.distance_m;
    };
    assert.ok(w(sm) <= w(sh) * 1.0000001, `seed ${seed}`);
  }
});

test('handlePlan: mặc định shortest/car, thùng ẩn/không tồn tại -> NOT_AVAILABLE, id trùng chỉ tính một lần', async () => {
  const stops = mkStops(3);
  const deps = { router: fakeRouter(), env: {}, searchMs: 30, loadBins: async (ids: number[]) => stops.filter((s) => ids.includes(s.id)) };
  const r = await handlePlan(deps, { start: { lat: 21, lng: 105.8 }, end: { lat: 21.2, lng: 105.9 }, bin_ids: [1, 2, 2, 3, 77] });
  assert.equal(r.status, 200);
  const body = r.body as any;
  assert.equal(body.mode, 'shortest'); assert.equal(body.vehicle, 'car');
  once(body.order, [1, 2, 3]);
  assert.deepEqual(body.unreachable.map((u: any) => [u.bin_id, u.reason]), [[77, 'NOT_AVAILABLE']]);
});

test('handlePlan: dữ liệu sai -> 400 BAD_INPUT; router lỗi -> 502 giữ danh sách và cho thử lại; 99 thùng -> TOO_MANY_STOPS', async () => {
  const stops = mkStops(99);
  const mk = (router: Router) => ({ router, env: {}, searchMs: 30, loadBins: async (ids: number[]) => stops.filter((s) => ids.includes(s.id)) });
  const pt = { lat: 21, lng: 105.8 };
  assert.equal((await handlePlan(mk(fakeRouter()), { start: pt })).status, 400);
  assert.equal((await handlePlan(mk(fakeRouter()), { start: pt, end: pt, bin_ids: [] })).status, 400);
  const down = await handlePlan(mk(fakeRouter({ failTable: true })), { start: pt, end: pt, bin_ids: [1, 2] });
  assert.equal(down.status, 502); assert.equal((down.body as any).retryable, true);
  const many = await handlePlan(mk(fakeRouter()), { start: pt, end: pt, bin_ids: stops.map((s) => s.id) });
  assert.equal(many.status, 400); assert.equal((many.body as any).code, 'TOO_MANY_STOPS');
  const bad = await handlePlan(mk(fakeRouter()), { start: pt, end: pt, bin_ids: [1], vehicle: 'walk' });
  assert.equal((bad.body as any).code, 'VEHICLE_UNAVAILABLE');
});
