// T09: tính lại chuyến giữ điểm đã xong, bỏ qua cần lý do, quyền theo vai trò
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRecompute, canCancelTrip, canCompleteStop, canRecompute, canStartTrip, canViewTrip, classifyStops, nextTripStatus,
  remainingStops, validateReason, type StopLike,
} from '../src/core/trip-flow.ts';

const stop = (id: number, seq: number, bin_id: number, status: StopLike['status'] = 'PENDING'): StopLike => ({ id, seq, bin_id, status });
const stops = [stop(1, 1, 10, 'DONE'), stop(2, 2, 20, 'SKIPPED'), stop(3, 3, 30), stop(4, 4, 40), stop(5, 5, 50)];

test('T09 tính lại: giữ nguyên điểm đã xong/bỏ qua, xếp lại điểm chờ, không mất không lặp', () => {
  const out = applyRecompute(stops, [50, 30, 40]);
  assert.deepEqual(out.filter((s) => s.status !== 'PENDING').map((s) => [s.bin_id, s.seq]), [[10, 1], [20, 2]]);
  assert.deepEqual(remainingStops(out).map((s) => [s.bin_id, s.seq]), [[50, 3], [30, 4], [40, 5]]);
  assert.equal(out.length, stops.length);
  assert.deepEqual([...out.map((s) => s.seq)].sort(), [1, 2, 3, 4, 5]);
});

test('T09 tính lại: điểm chờ không được xếp (không tới được) xếp cuối, id lạ/trùng bị bỏ', () => {
  const out = applyRecompute(stops, [50, 50, 999, 30]);
  assert.deepEqual(remainingStops(out).map((s) => s.bin_id), [50, 30, 40]);
  assert.equal(new Set(out.map((s) => s.bin_id)).size, 5);
});

test('T09 tự hoàn tất khi không còn điểm chờ', () => {
  assert.equal(nextTripStatus('IN_PROGRESS', [stop(1, 1, 1, 'DONE'), stop(2, 2, 2, 'SKIPPED')]), 'COMPLETED');
  assert.equal(nextTripStatus('IN_PROGRESS', [stop(1, 1, 1, 'DONE'), stop(2, 2, 2)]), 'IN_PROGRESS');
  assert.equal(nextTripStatus('CANCELLED', [stop(1, 1, 1, 'DONE')]), 'CANCELLED');
  assert.equal(nextTripStatus('IN_PROGRESS', []), 'IN_PROGRESS');
});

test('T09 bỏ qua/sự cố bắt buộc có lý do 1..300 ký tự', () => {
  assert.equal(validateReason(undefined).ok, false);
  assert.equal(validateReason('   ').ok, false);
  assert.equal(validateReason('x'.repeat(301)).ok, false);
  assert.deepEqual(validateReason('  Cổng khoá  '), { ok: true, reason: 'Cổng khoá' });
  assert.equal(validateReason('x'.repeat(300)).ok, true);
});

const trip = { status: 'IN_PROGRESS' as const, assigned_to: 7, created_by: 1 };
test('T09 quyền: nhân viên chỉ chuyến của mình, sinh viên không có gì', () => {
  const mine = { id: 7, role: 'COLLECTOR' as const }, other = { id: 8, role: 'COLLECTOR' as const };
  const admin = { id: 1, role: 'ADMIN' as const }, student = { id: 9, role: 'STUDENT' as const };
  assert.ok(canViewTrip(trip, mine) && canViewTrip(trip, admin) && canViewTrip(trip, { id: 1, role: 'COLLECTOR' }));
  assert.ok(!canViewTrip(trip, other) && !canViewTrip(trip, student));
  assert.ok(canCompleteStop(trip, stop(1, 1, 1), mine).ok && canCompleteStop(trip, stop(1, 1, 1), admin).ok);
  assert.equal(canCompleteStop(trip, stop(1, 1, 1), other).ok, false);
  assert.equal(canCompleteStop(trip, stop(1, 1, 1), student).ok, false);
  // người tạo nhưng không được giao: xem được, không thao tác được
  assert.equal(canCompleteStop(trip, stop(1, 1, 1), { id: 1, role: 'COLLECTOR' }).ok, false);
  assert.equal(canRecompute(trip, student).ok, false);
  assert.equal(canCancelTrip(trip, mine).ok, false);
  assert.ok(canCancelTrip(trip, { id: 1, role: 'COLLECTOR' }).ok && canCancelTrip(trip, admin).ok);
});

test('trạng thái chuyến chặn thao tác sai', () => {
  const mine = { id: 7, role: 'COLLECTOR' as const };
  const planned = { ...trip, status: 'PLANNED' as const };
  assert.equal(canCompleteStop(planned, stop(1, 1, 1), mine).ok, false);
  assert.equal(canCompleteStop(trip, stop(1, 1, 1, 'DONE'), mine).ok, false);
  assert.ok(canStartTrip(planned, mine).ok);
  assert.equal(canStartTrip(trip, mine).ok, false);
  assert.equal(canRecompute({ ...trip, status: 'COMPLETED' }, mine).ok, false);
});

test('phân loại thùng: không bỏ lặng lẽ, khử trùng, giữ thứ tự', () => {
  const bins = [
    { id: 1, code: 'A', name: 'a', status: 'ACTIVE', lat: 21, lng: 105 }, { id: 2, code: 'B', name: 'b', status: 'HIDDEN', lat: 21, lng: 105 },
    { id: 3, code: 'C', name: 'c', status: 'ACTIVE', lat: null, lng: null },
  ];
  const r = classifyStops([3, 1, 1, 2, 99], bins);
  assert.deepEqual(r.usable.map((b) => b.id), [1]);
  assert.deepEqual(r.unreachable.map((u) => [u.bin_id, u.reason]), [[3, 'NO_COORDINATES'], [2, 'NOT_AVAILABLE'], [99, 'NOT_AVAILABLE']]);
});
