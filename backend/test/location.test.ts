import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLocation, haversineM, inHanoiSoftBounds, validateCoords } from '../src/core/location.ts';

test('T02: toạ độ không hợp lệ bị từ chối', () => {
  for (const [a, b] of [[NaN, 105], [21, Infinity], [91, 105], [21, 181], [0, 0], ['21', 105], [null, null]] as [unknown, unknown][]) {
    assert.equal(validateCoords(a, b).ok, false, `${a},${b}`);
  }
  assert.equal(validateCoords(21.0049, 105.8445).ok, true);
});

test('T02: gần trùng 5 m cảnh báo, 20 m thì không', () => {
  const base = { lat: 21.0049, lng: 105.8445 };
  const at = (dLat: number) => ({ id: 7, lat: base.lat + dLat, lng: base.lng });
  const m5 = 5 / 111_320, m20 = 20 / 111_320;
  assert.ok(haversineM(base, at(m5)) < 6);
  const near = checkLocation(base.lat, base.lng, [at(m5)]);
  assert.deepEqual(near.map((w) => w.code), ['NEAR_DUPLICATE']);
  assert.equal(near[0].other_bin_id, 7);
  assert.deepEqual(checkLocation(base.lat, base.lng, [at(m20), { id: 8, lat: null, lng: null }]), []);
});

test('T02: xa Hà Nội cảnh báo mềm, điểm trong HUST thì không', () => {
  assert.deepEqual(checkLocation(10.78, 106.7, []).map((w) => w.code), ['FAR_FROM_HANOI']); // TP.HCM
  assert.deepEqual(checkLocation(21.0049, 105.8445, []), []);
  assert.equal(inHanoiSoftBounds(21.4, 106.02), true);
  assert.equal(inHanoiSoftBounds(21.41, 105.8), false);
});
