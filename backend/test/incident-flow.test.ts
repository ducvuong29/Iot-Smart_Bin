// T08 (QR sau khi đổi tên, sinh viên không có quyền quản lý) và T09 (chuỗi trạng thái phản ánh)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { IncidentStatus } from '../../web/lib/api-types.mts';
import {
  canTransition, canViewIncident, transitionDenial, distanceM, nearestAvailable, nextAssignee, resolveLookup, studentCanSee,
} from '../src/core/incident-flow.ts';

const admin = { role: 'ADMIN', id: 1 } as const;
const col = { role: 'COLLECTOR', id: 2 } as const;
const col2 = { role: 'COLLECTOR', id: 3 } as const;
const stu = { role: 'STUDENT', id: 9 } as const;

test('T09: chuỗi hợp lệ Mới -> Đã tiếp nhận -> Đang xử lý -> Hoàn thành', () => {
  assert.equal(canTransition('NEW', 'ACKNOWLEDGED', col, null), true);
  assert.equal(canTransition('ACKNOWLEDGED', 'IN_PROGRESS', col, 2), true);
  assert.equal(canTransition('IN_PROGRESS', 'DONE', col, 2), true);
  assert.equal(canTransition('ACKNOWLEDGED', 'IN_PROGRESS', admin, 2), true);
});

test('T09: nhảy bước, lùi, giữ nguyên, sau Hoàn thành đều bị từ chối', () => {
  const all: IncidentStatus[] = ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'DONE'];
  for (const from of all) for (const to of all) {
    assert.equal(canTransition(from, to, admin, 2), all.indexOf(to) === all.indexOf(from) + 1, `${from}->${to}`);
  }
});

test('T09: chỉ người phụ trách hoặc ADMIN được đẩy tiếp; sinh viên không bao giờ', () => {
  assert.equal(canTransition('ACKNOWLEDGED', 'IN_PROGRESS', col2, 2), false);
  assert.equal(canTransition('IN_PROGRESS', 'DONE', col2, 2), false);
  assert.equal(canTransition('ACKNOWLEDGED', 'IN_PROGRESS', col, null), false);
  assert.equal(canTransition('NEW', 'ACKNOWLEDGED', stu, null), false);
});

test('T09: sai người -> FORBIDDEN (403), sai bước -> ILLEGAL (409)', () => {
  assert.equal(transitionDenial('ACKNOWLEDGED', 'IN_PROGRESS', col2, 2), 'FORBIDDEN');
  assert.equal(transitionDenial('NEW', 'DONE', admin, null), 'ILLEGAL');
  assert.equal(transitionDenial('IN_PROGRESS', 'DONE', col, 2), null);
});

test('T09: tiếp nhận bắt buộc có người phụ trách', () => {
  assert.equal(nextAssignee('ACKNOWLEDGED', col, null), 2);          // mặc định là chính người tiếp nhận
  assert.equal(nextAssignee('ACKNOWLEDGED', col, null, 2), 2);
  assert.equal(nextAssignee('ACKNOWLEDGED', col, null, 3), null);    // nhân viên không giao cho người khác
  assert.equal(nextAssignee('ACKNOWLEDGED', admin, null, 3), 3);     // ADMIN được giao
  assert.equal(nextAssignee('IN_PROGRESS', admin, 2, 7), 2);         // bước sau giữ nguyên người phụ trách
  for (const a of [admin, col]) assert.notEqual(nextAssignee('ACKNOWLEDGED', a, null), null);
});

test('T09: sinh viên chỉ xem phản ánh của mình', () => {
  assert.equal(canViewIncident(stu, 9), true);
  assert.equal(canViewIncident(stu, 8), false);
  assert.equal(canViewIncident(col, 8), true);
});

test('T08: mã QR vẫn trỏ đúng thùng sau khi đổi tên', async () => {
  const store = [{ id: 5, code: 'C7-01', name: 'Thùng C7', status: 'ACTIVE' }];
  const deps = { findByCode: async (c: string) => store.find((b) => b.code === c) };
  const before = await resolveLookup('C7-01', 'STUDENT', deps);
  store[0].name = 'Thùng cổng C7 (đã đổi tên)';
  const after = await resolveLookup('C7-01', 'STUDENT', deps);
  assert.ok(before.status === 200 && after.status === 200);
  assert.equal(after.bin.id, before.bin.id);
  assert.equal(after.bin.name, 'Thùng cổng C7 (đã đổi tên)');
});

test('T08: tra cứu: mã sai 400, không có 404, sinh viên không thấy thùng ẩn, nhân viên thấy', async () => {
  const deps = { findByCode: async (c: string) => (c === 'H1' ? { id: 1, status: 'HIDDEN' } : undefined) };
  assert.equal((await resolveLookup('a b', 'STUDENT', deps)).status, 400);
  assert.equal((await resolveLookup('X9', 'ADMIN', deps)).status, 404);
  assert.equal((await resolveLookup('H1', 'STUDENT', deps)).status, 404);
  assert.equal((await resolveLookup('H1', 'COLLECTOR', deps)).status, 200);
});

test('T08: sinh viên xem/báo mọi thùng ACTIVE (không giới hạn khuôn viên), không thùng ẩn', () => {
  assert.equal(studentCanSee({ status: 'ACTIVE' }), true);
  assert.equal(studentCanSee({ status: 'HIDDEN' }), false);
});

test('T08: thùng gần nhất bỏ FULL/OFFLINE/UNKNOWN/ẩn/thiếu toạ độ, sắp theo khoảng cách', () => {
  const mk = (id: number, lat: number | null, state: string, status = 'ACTIVE') => ({ id, lat, lng: lat === null ? null : 105.8, state, status });
  const bins = [mk(1, 21.001, 'NORMAL'), mk(2, 21.0005, 'FULL'), mk(3, 21.002, 'WARN'), mk(4, 21.0003, 'OFFLINE'),
    mk(5, 21.0002, 'UNKNOWN'), mk(6, null, 'NORMAL'), mk(7, 21.0001, 'NORMAL', 'HIDDEN')];
  const out = nearestAvailable(bins, { lat: 21, lng: 105.8 }, 5);
  assert.deepEqual(out.map((b) => b.id), [1, 3]);
  assert.ok(out[0].distance_m > 100 && out[0].distance_m < 120);
  assert.equal(nearestAvailable(bins, { lat: 21, lng: 105.8 }, 1).length, 1);
  assert.equal(Math.round(distanceM({ lat: 21, lng: 105.8 }, { lat: 21, lng: 105.8 })), 0);
});

// Vai trò: cổng ADMIN/COLLECTOR đặt TRƯỚC mọi đường quản lý; sinh viên chỉ vào được lookup/student/incidents
test('T08: sinh viên không sửa vị trí / cấu hình / duyệt nhiệm vụ qua API (kiểm tra thứ tự mount và guard)', () => {
  const api = readFileSync(new URL('../src/api.ts', import.meta.url), 'utf8');
  const gate = api.indexOf("api.use(requireAuth('ADMIN', 'COLLECTOR'))");
  assert.ok(gate > 0);
  for (const m of ["api.use('/lookup'", "api.use('/student'", "api.use('/incidents'", "api.use('/collection-tasks'"]) {
    const at = api.indexOf(m);
    assert.ok(at > 0 && at < gate, `${m} phải ở trước cổng`);
  }
  for (const m of ["api.use('/bins'", "api.use('/trips'", "api.use('/collections'", "api.use('/stats'", "api.use('/route'"]) {
    assert.ok(api.indexOf(m) > gate, `${m} phải ở sau cổng ADMIN/COLLECTOR`);
  }
  const tasks = readFileSync(new URL('../src/collection-tasks.ts', import.meta.url), 'utf8');
  assert.match(tasks, /taskApi\.post\('\/:id\/reject', requireAuth\('ADMIN'\)/);
  assert.match(tasks, /taskApi\.post\('\/:id\/finish', requireAuth\('ADMIN', 'COLLECTOR'\)/);
  assert.match(tasks, /taskApi\.put\('\/drop-point', requireAuth\('ADMIN'\)/);
  const inc = readFileSync(new URL('../src/routes/incidents.ts', import.meta.url), 'utf8');
  assert.match(inc, /'\/:id\/status', requireAuth\('ADMIN', 'COLLECTOR'\)/);
});

test('T08: requireAuth chặn STUDENT bằng 403', async () => {
  process.env.JWT_SECRET = 'test-secret';
  const { requireAuth, signToken } = await import('../src/auth.ts');
  const token = signToken({ id: 9, name: 'SV', role: 'STUDENT' });
  let status = 0;
  let nexted = false;
  const res = { status(s: number) { status = s; return this; }, json() { return this; }, locals: {} } as any;
  requireAuth('ADMIN', 'COLLECTOR')({ headers: { authorization: `Bearer ${token}` } } as any, res, () => { nexted = true; });
  assert.equal(status, 403);
  assert.equal(nexted, false);
});
