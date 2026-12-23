import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type BinRepo, HttpError, makeBinService } from '../src/core/bin-service.ts';
import { parseJpegBase64 } from '../src/core/bin-photo.ts';
import type { Bin } from '../src/state.ts';

const baseBin = {
  id: 1, area_id: 1, code: 'BIN-01', name: 'Thùng C7', lat: 21.0049, lng: 105.8445, height_cm: 50, full_dist_cm: 2, warn_pct: 30,
  full_pct: 80, period_s: 60, sample_s: 10, change_pct: 5, jump_pct: 30, confirm_pct: 5, tolerance_cm: 5, drop_pct: 30,
  source: 'REAL', status: 'ACTIVE', address: null, location_note: null, location_source: null, location_accuracy_m: null,
} as unknown as Bin;

function setup(others: { id: number; lat: number | null; lng: number | null }[] = []) {
  let bin = { ...baseBin };
  const updates: Record<string, unknown>[] = [];
  const repo: BinRepo = {
    get: async (id) => (id === 1 ? { ...bin } : undefined),
    others: async () => others,
    findOrCreateArea: async () => 9,
    update: async (_id, patch) => { updates.push(patch); bin = { ...bin, ...patch } as Bin; return { ...bin }; },
  };
  const calls: string[] = [];
  const gateway = {
    publishConfig: () => { calls.push('publishConfig'); },
    clearConfig: () => { calls.push('clearConfig'); },
    sendCommand: () => { calls.push('sendCommand'); return true; },
  };
  return { svc: makeBinService({ repo, gateway }), calls, updates, get bin() { return bin; } };
}
const user = { id: 3 };
const rejects = (p: Promise<unknown>, status: number) =>
  assert.rejects(p, (e) => e instanceof HttpError && e.status === status);

test('T03: sửa tên, địa chỉ, ghim, khu vực -> 0 lệnh MQTT, giữ code và source', async () => {
  const t = setup();
  await t.svc.updateManagement(1, { name: 'Tên mới' }, user);
  await t.svc.updateManagement(1, { address: '1 Đại Cồ Việt', location_note: 'Cạnh cổng B1' }, user);
  await t.svc.updateManagement(1, { area_name: 'Khu mới' }, user);
  await t.svc.updateManagement(1, { area_id: 4 }, user);
  const moved = await t.svc.updateManagement(1, { lat: 21.0051, lng: 105.8447, location_confirmed: true, location_source: 'GPS', location_accuracy_m: 12 }, user);
  assert.equal(t.calls.length, 0);
  assert.equal(moved.code, 'BIN-01');
  assert.equal(moved.source, 'REAL');
  assert.equal(moved.location_source, 'GPS');
  for (const u of t.updates) assert.ok(!('code' in u) && !('source' in u) && !('status' in u));
  assert.equal(t.updates[4].location_updated_by, 3);
});

test('T03: schema strict từ chối trường cấu hình/danh tính', async () => {
  const t = setup();
  for (const body of [{ warn_pct: 40 }, { period_s: 10 }, { source: 'SIMULATED' }, { code: 'X' }, { status: 'HIDDEN' }, { name: 'a', foo: 1 }]) {
    await rejects(t.svc.updateManagement(1, body, user), 400);
  }
  assert.equal(t.updates.length, 0);
  assert.equal(t.calls.length, 0);
});

test('T02: vị trí cần xác nhận, đủ lat+lng, toạ độ hợp lệ', async () => {
  const t = setup();
  await rejects(t.svc.updateManagement(1, { lat: 21, lng: 105.8 }, user), 400);
  await rejects(t.svc.updateManagement(1, { lat: 21, location_confirmed: true }, user), 400);
  await rejects(t.svc.updateManagement(1, { lat: 0, lng: 0, location_confirmed: true }, user), 400);
  await rejects(t.svc.updateManagement(1, { lat: 95, lng: 105, location_confirmed: true }, user), 400);
  await rejects(t.svc.updateManagement(1, { lat: 21, lng: 105.8, location_confirmed: false }, user), 400);
  await rejects(t.svc.updateManagement(1, { area_id: 1, area_name: 'x' }, user), 400);
  await rejects(t.svc.updateManagement(2, { name: 'x' }, user), 404);
  assert.equal(t.updates.length, 0);
});

test('T02: cảnh báo mềm trả 409 và KHÔNG lưu; xác nhận lại thì lưu', async () => {
  const t = setup([{ id: 2, lat: 21.0051, lng: 105.8447 }]);
  const dup = { lat: 21.0051, lng: 105.8447, location_confirmed: true as const };
  await assert.rejects(t.svc.updateManagement(1, { ...dup, name: 'B' }, user), (e) =>
    e instanceof HttpError && e.status === 409 && (e.extra.warnings as { code: string }[])[0].code === 'NEAR_DUPLICATE');
  assert.equal(t.updates.length, 0); // không lưu cả tên
  await t.svc.updateManagement(1, { ...dup, acknowledge_warnings: true }, user);
  assert.equal(t.updates.length, 1);

  const far = setup();
  await assert.rejects(far.svc.updateManagement(1, { lat: 10.78, lng: 106.7, location_confirmed: true }, user), (e) =>
    e instanceof HttpError && e.status === 409 && (e.extra.warnings as { code: string }[])[0].code === 'FAR_FROM_HANOI');
  assert.equal(far.updates.length, 0);
});

test('T03: updateConfig đổi warn_pct -> đúng 1 publishConfig; không đổi -> 0', async () => {
  const t = setup();
  await t.svc.updateConfig(1, { warn_pct: 40 });
  assert.deepEqual(t.calls, ['publishConfig']);
  await t.svc.updateConfig(1, { warn_pct: 40, full_pct: 80 });
  await t.svc.updateConfig(1, {});
  assert.deepEqual(t.calls, ['publishConfig']);
  await rejects(t.svc.updateConfig(1, { warn_pct: 90 }), 400); // warn >= full
  await rejects(t.svc.updateConfig(1, { name: 'x' }), 400);    // trường quản lý không vào đường cấu hình
  await rejects(t.svc.updateConfig(1, { warn_pct: 0 }), 400);
  assert.equal(t.calls.length, 1);
});

test('T03: ảnh JPEG hợp lệ / sai', () => {
  const jpeg = Buffer.from([255, 216, 255, 0, 1, 2, 255, 217]).toString('base64');
  assert.ok(parseJpegBase64(jpeg));
  assert.equal(parseJpegBase64(Buffer.from('not a jpeg').toString('base64')), null);
  assert.equal(parseJpegBase64('***'), null);
});

test('T03: mã nguồn đường quản lý không nhắc tới MQTT', () => {
  for (const f of ['../src/routes/bin-management.ts', '../src/routes/bin-repo.ts', '../src/core/bin-photo.ts', '../src/core/location.ts']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!/mqtt|publishConfig|clearConfig|sendCommand/i.test(src.replace(/noDevice[\s\S]*?\n};/, '')), f);
  }
  const svc = readFileSync(new URL('../src/core/bin-service.ts', import.meta.url), 'utf8');
  const mgmt = svc.slice(svc.indexOf('async function updateManagement'), svc.indexOf('async function updateConfig'));
  assert.ok(!/gateway/.test(mgmt));
});
