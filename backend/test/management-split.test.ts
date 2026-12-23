// T03 (phần thuần): sửa thông tin quản lý không làm đổi cấu hình thiết bị; chỉ đổi cấu hình mới cần đẩy MQTT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_FIELDS, MANAGEMENT_FIELDS, configChanged, splitBinUpdate } from '../src/core/bin-config.ts';

const bin = {
  name: 'Thùng C7', area_id: 1, lat: 21.0, lng: 105.8, address: null, height_cm: 50, full_dist_cm: 2, warn_pct: 30, full_pct: 80,
  period_s: 60, sample_s: 10, change_pct: 5, jump_pct: 30, confirm_pct: 5, tolerance_cm: 5, drop_pct: 30, source: 'REAL', status: 'ACTIVE',
};

test('T03: hai nhóm trường tách bạch', () => {
  assert.equal(CONFIG_FIELDS.filter((f) => (MANAGEMENT_FIELDS as readonly string[]).includes(f)).length, 0);
  assert.ok(!(MANAGEMENT_FIELDS as readonly string[]).includes('code'));
});

test('T03: đổi tên, địa chỉ, ghim, khu vực -> cấu hình không đổi (không đẩy MQTT)', () => {
  assert.equal(configChanged(bin, { ...bin, name: 'Tên mới' }), false);
  assert.equal(configChanged(bin, { ...bin, address: '1 Đại Cồ Việt', lat: 21.1, lng: 105.9, area_id: 9 }), false);
});

test('T03: đổi warn_pct / status / chu kỳ -> cấu hình đổi (đẩy đúng 1 lần)', () => {
  assert.equal(configChanged(bin, { ...bin, warn_pct: 40 }), true);
  assert.equal(configChanged(bin, { ...bin, status: 'HIDDEN' }), true);
  assert.equal(configChanged(bin, { ...bin, period_s: 120 }), true);
  assert.equal(configChanged(bin, { ...bin, height_cm: '50' }), false); // so theo giá trị
});

test('T03: PUT cũ chỉ đổi tên -> splitBinUpdate cho phần cấu hình rỗng', () => {
  const { management, config } = splitBinUpdate({ name: 'X' });
  assert.deepEqual(management, { name: 'X' });
  assert.deepEqual(config, {});
  const mixed = splitBinUpdate({ name: 'X', warn_pct: 40, address: 'a', code: 'HACK', lat: 1 });
  assert.deepEqual(Object.keys(mixed.management).sort(), ['address', 'lat', 'name']);
  assert.deepEqual(mixed.config, { warn_pct: 40 }); // code không thuộc nhóm nào
});
