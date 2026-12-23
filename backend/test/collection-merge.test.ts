// T05: một lần thu gom được báo bởi nhiều nguồn chỉ tạo đúng 1 sự kiện
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type MergeCandidate, planCollection, verificationOf } from '../src/core/collection-merge.ts';

const W = 10 * 60_000;
const T0 = new Date('2026-12-23T03:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const ev = (o: Partial<MergeCandidate> = {}): MergeCandidate => ({
  id: 1, collected_at: T0, methods: ['AUTO_DETECT'], fill_after: 5, user_id: null, confirmed_by: null, ...o,
});

test('T05: tự phát hiện rồi xác nhận tay -> gộp 1, có cả hai phương thức, confirmed_by, fill_after giữ nguyên', () => {
  const plan = planCollection([ev()], { at: at(3), method: 'MANUAL', fillAfter: 0, userId: 7 }, { windowMs: W, since: null });
  assert.equal(plan.action, 'merge');
  if (plan.action !== 'merge') return;
  assert.deepEqual(plan.patch.methods, ['AUTO_DETECT', 'MANUAL']);
  assert.equal(plan.patch.confirmed_by, 7);
  assert.equal(plan.patch.user_id, null); // không gán tên cho lượt tự phát hiện
  assert.equal(plan.patch.fill_after, 5);
});

test('T05: xác nhận tay rồi tự phát hiện -> gộp 1, người xác nhận giữ nguyên, điền mức sau còn thiếu', () => {
  const manual = ev({ methods: ['MANUAL'], user_id: 7, fill_after: null });
  const plan = planCollection([manual], { at: at(-2), method: 'AUTO_DETECT', fillAfter: 4, userId: null }, { windowMs: W, since: null });
  assert.equal(plan.action, 'merge');
  if (plan.action !== 'merge') return;
  assert.deepEqual(plan.patch.methods, ['MANUAL', 'AUTO_DETECT']);
  assert.equal(plan.patch.user_id, 7);
  assert.equal(plan.patch.fill_after, 4);
  assert.equal(plan.patch.confirmed_by, null);
});

test('T05: nút + tự phát hiện -> 1 sự kiện, hai phương thức, không tên người', () => {
  const plan = planCollection([ev({ methods: ['BUTTON'], fill_after: null })], { at: at(1), method: 'AUTO_DETECT', fillAfter: 3, userId: null }, { windowMs: W, since: null });
  assert.equal(plan.action, 'merge');
  if (plan.action !== 'merge') return;
  assert.deepEqual(plan.patch.methods, ['BUTTON', 'AUTO_DETECT']);
  assert.equal(plan.patch.confirmed_by, null);
  assert.equal(plan.patch.user_id, null);
});

test('T05: cùng phương thức báo lại không nhân đôi methods', () => {
  const plan = planCollection([ev()], { at: at(1), method: 'AUTO_DETECT', fillAfter: null, userId: null }, { windowMs: W, since: null });
  assert.equal(plan.action === 'merge' && plan.patch.methods.length, 1);
});

test('T05: cách nhau 11 phút -> tạo sự kiện mới; 10 phút -> vẫn gộp', () => {
  assert.equal(planCollection([ev()], { at: at(11), method: 'AUTO_DETECT', fillAfter: null, userId: null }, { windowMs: W, since: null }).action, 'create');
  assert.equal(planCollection([ev()], { at: at(10), method: 'AUTO_DETECT', fillAfter: null, userId: null }, { windowMs: W, since: null }).action, 'merge');
});

test('T05: since loại các sự kiện cũ hơn mốc giao nhiệm vụ; đường nhiệm vụ ghi user_id', () => {
  const old = ev({ collected_at: at(-5) });
  const incoming = { at: at(0), method: 'MANUAL' as const, fillAfter: null, userId: 9 };
  assert.equal(planCollection([old], incoming, { windowMs: W, since: at(-1) }).action, 'create');
  const fresh = ev({ collected_at: at(-1), user_id: null });
  const plan = planCollection([fresh], incoming, { windowMs: W, since: at(-2) });
  assert.equal(plan.action === 'merge' && plan.patch.user_id, 9);
});

test('T05: nhiều ứng viên -> gộp vào sự kiện sớm nhất', () => {
  const plan = planCollection([ev({ id: 2, collected_at: at(2) }), ev({ id: 1, collected_at: at(-1) })], { at: at(0), method: 'BUTTON', fillAfter: null, userId: null }, { windowMs: W, since: null });
  assert.equal(plan.action === 'merge' && plan.target_id, 1);
});

test('T05: thiếu mức sau thu -> Chờ xác minh; có mẫu kế tiếp hoặc giá trị sự kiện -> Đã xác minh', () => {
  assert.deepEqual(verificationOf(null, null), { verification: 'PENDING', fill_after: null, fill_after_source: null });
  assert.deepEqual(verificationOf(null, 6), { verification: 'VERIFIED', fill_after: 6, fill_after_source: 'NEXT_SAMPLE' });
  assert.deepEqual(verificationOf(0, 6), { verification: 'VERIFIED', fill_after: 0, fill_after_source: 'EVENT' });
});
