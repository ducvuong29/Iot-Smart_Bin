import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clusterPoints } from '../../web/lib/cluster.mts';
import { DEFAULT_FILTERS, filterToQuery, parseStoredFilter } from '../../web/lib/filters.mts';
import { HANOI_SOFT_BOUNDS, HANOI_VIEW, HUST_VIEW, inHanoiSoftBounds } from '../../web/lib/geo.mts';
import { matchBin, normalizeVi } from '../../web/lib/search.mts';

const pt = (id: number, lat: number, lng: number, state: 'FULL' | 'WARN' | 'NORMAL' | 'UNKNOWN' | 'OFFLINE' = 'NORMAL') => ({ id, lat, lng, state });
const bin = (code: string, name: string, extra: Partial<{ address: string; location_note: string; area_name: string }> = {}) =>
  ({ code, name, address: null, location_note: null, area_name: null, ...extra });

test('gom cụm: điểm gần nhau gộp, tổng số được giữ, trạng thái tệ nhất thắng', () => {
  const pts = [pt(1, 21.0049, 105.8445), pt(2, 21.00491, 105.84451, 'FULL'), pt(3, 21.00492, 105.84452, 'WARN'), pt(4, 21.05, 105.9)];
  const out = clusterPoints(pts, 12);
  assert.equal(out.reduce((s, c) => s + c.count, 0), pts.length);
  const big = out.find((c) => c.count === 3)!;
  assert.equal(big.state, 'FULL');
  assert.deepEqual(big.items.map((p) => p.id), [1, 2, 3]);
  assert.equal(out.length, 2);
});

test('gom cụm: tách ra khi phóng to, mức tối đa chỉ gộp điểm trùng toạ độ', () => {
  const pts = [pt(1, 21.0049, 105.8445), pt(2, 21.0058, 105.8445), pt(3, 21.0058, 105.8445)]; // 1 cách 2 khoảng 100 m; 2 và 3 trùng nhau
  assert.equal(clusterPoints(pts, 10).length, 1);
  assert.equal(clusterPoints(pts, 16).length, 2);
  const max = clusterPoints(pts, 18);
  assert.equal(max.length, 2);
  assert.equal(max.reduce((s, c) => s + c.count, 0), 3);
  assert.equal(max.find((c) => c.count === 2)!.items.length, 2);
});

test('gom cụm: kết quả xác định, không phụ thuộc thứ tự đầu vào', () => {
  const pts = [pt(3, 21.0049, 105.8445), pt(1, 21.00491, 105.84451), pt(2, 21.2, 105.9)];
  const a = clusterPoints(pts, 14);
  const b = clusterPoints([...pts].reverse(), 14);
  assert.deepEqual(a.map((c) => [c.key, c.items.map((p) => p.id)]).sort(), b.map((c) => [c.key, c.items.map((p) => p.id)]).sort());
});

test('tìm kiếm không phân biệt dấu và hoa thường, theo mã/tên/địa chỉ/ghi chú/khu vực', () => {
  assert.equal(normalizeVi('Tạ Quang Bửu Đại Học'), 'ta quang buu dai hoc');
  const a = bin('HUST-C7-01', 'Thùng C7 tầng 1', { area_name: 'Đại học Bách khoa Hà Nội' });
  const b = bin('HN-0002', 'Thùng cổng chính', { address: 'Số 1 Tạ Quang Bửu, Hai Bà Trưng', location_note: 'cạnh trạm gửi xe' });
  assert.equal(matchBin(a, 'bach khoa'), true);
  assert.equal(matchBin(b, 'bach khoa'), false);
  assert.equal(matchBin(a, 'C7'), true);
  assert.equal(matchBin(b, 'C7'), false);
  assert.equal(matchBin(b, 'tạ quang bửu'), true);
  assert.equal(matchBin(b, 'TA QUANG BUU hai ba trung'), true);
  assert.equal(matchBin(b, 'gui xe'), true);
  assert.equal(matchBin(a, ''), true);
});

test('tìm kiếm không phụ thuộc khung nhìn: thùng ngoài Bách khoa vẫn được tìm thấy', () => {
  const far = bin('HN-0100', 'Thùng Hồ Gươm', { area_name: 'Hoàn Kiếm' });
  assert.equal(matchBin(far, 'ho guom'), true);
  assert.ok(HANOI_VIEW.bounds[1][0] > HUST_VIEW.bounds[1][0]); // khung Hà Nội rộng hơn Bách khoa
});

test('bộ lọc: chuỗi truy vấn và khứ hồi lưu trữ', () => {
  assert.equal(filterToQuery(DEFAULT_FILTERS).toString(), 'source=real');
  assert.equal(filterToQuery({ area: 5, source: 'both' }).toString(), 'area=5&source=both');
  assert.equal(filterToQuery({ area: 'none', source: 'sim' }).toString(), 'area=none&source=sim');
  for (const f of [DEFAULT_FILTERS, { area: 7, source: 'both' as const }, { area: 'none' as const, source: 'sim' as const }]) {
    assert.deepEqual(parseStoredFilter(JSON.stringify(f)), f);
  }
});

test('bộ lọc: JSON hỏng hoặc sai kiểu quay về mặc định (Toàn Hà Nội, nguồn thật)', () => {
  assert.deepEqual(DEFAULT_FILTERS, { area: null, source: 'real' });
  for (const raw of [null, undefined, '', '{oops', 'null', '[]', '{"area":"abc","source":"x"}', '{"area":-3,"source":5}']) {
    assert.deepEqual(parseStoredFilter(raw), DEFAULT_FILTERS, String(raw));
  }
});

test('khung nhìn: Bách khoa nằm trong ranh giới mềm Hà Nội', () => {
  assert.equal(inHanoiSoftBounds(HUST_VIEW.center[0], HUST_VIEW.center[1]), true);
  assert.equal(inHanoiSoftBounds(10.8, 106.7), false);
  assert.ok(HANOI_SOFT_BOUNDS.latMin < HANOI_VIEW.bounds[0][0] && HANOI_VIEW.bounds[1][0] < HANOI_SOFT_BOUNDS.latMax);
});
