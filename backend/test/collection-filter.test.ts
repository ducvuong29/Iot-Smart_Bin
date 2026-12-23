// T06 (phần chuẩn đối chiếu): nhật ký, xuất file và thống kê dùng chung một bộ lọc
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type FilterableEvent, buildCollectionWhere, eventMatches, parseCollectionFilter,
} from '../src/core/collection-filter.ts';
import { FilterError, listDays, resolvePeriod } from '../src/core/period.ts';

const TZ = 'Asia/Ho_Chi_Minh';
const now = new Date('2026-12-23T03:00:00Z');
const HUST = 1, OTHER = 2, MOVED = 3;
const day = (d: string, h = 8) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00+07:00`);

type Ev = FilterableEvent & { id: number };
const ev = (id: number, o: Partial<Ev>): Ev => ({
  id, bin_id: 1, bin_status: 'ACTIVE', bin_area_id: HUST, bin_source: 'REAL', collected_at: day('2026-12-23'),
  snapshot_at: day('2026-12-23'), area_id: HUST, source: 'REAL', user_id: null, confirmed_by: null, methods: ['AUTO_DETECT'], ...o,
});
// A: HUST thật; B: khu khác thật (2 lượt); C: HUST mô phỏng
const A = ev(1, { bin_id: 1 });
const B1 = ev(2, { bin_id: 2, bin_area_id: OTHER, area_id: OTHER });
const B2 = ev(3, { bin_id: 2, bin_area_id: OTHER, area_id: OTHER, user_id: 5, methods: ['MANUAL'] });
const C = ev(4, { bin_id: 3, bin_source: 'SIMULATED', source: 'SIMULATED' });
const events = [A, B1, B2, C];
const f = (q: Record<string, unknown>) => parseCollectionFilter({ preset: 'today', ...q }, now, TZ);
const count = (q: Record<string, unknown>, rows = events) => rows.filter((e) => eventMatches(e, f(q))).length;

test('T06: nguồn thật -> 3 lượt dù chọn khu nào; khu HUST -> 1; cả hai -> 4 (3 thật + 1 mô phỏng)', () => {
  assert.equal(count({}), 3);
  assert.equal(count({ area: String(HUST) }), 1);
  assert.equal(count({ source: 'both' }), 4);
  const both = events.filter((e) => eventMatches(e, f({ source: 'both' })));
  assert.deepEqual([both.filter((e) => (e.source ?? e.bin_source) === 'REAL').length, both.filter((e) => e.source === 'SIMULATED').length], [3, 1]);
  assert.equal(count({ source: 'sim' }), 1);
});

test('T06: B chuyển khu vực -> lượt cũ giữ khu lúc thu, lượt mới theo khu mới', () => {
  const newB = ev(5, { bin_id: 2, bin_area_id: MOVED, area_id: MOVED });
  const oldB = [B1, B2].map((e) => ({ ...e, bin_area_id: MOVED }));
  const rows = [A, ...oldB, newB];
  assert.equal(count({ area: String(OTHER) }, rows), 2);
  assert.equal(count({ area: String(MOVED) }, rows), 1);
});

test('T06: bản ghi cũ (không snapshot) lấy khu và nguồn hiện tại của thùng; snapshot NULL area nghĩa là chưa gán', () => {
  const legacy = ev(6, { snapshot_at: null, area_id: null, source: null, bin_area_id: OTHER });
  assert.equal(count({ area: String(OTHER) }, [legacy]), 1);
  assert.equal(count({ area: 'none' }, [legacy]), 0);
  const unassigned = ev(7, { area_id: null, bin_area_id: HUST }); // lúc thu chưa gán khu, sau đó mới gán
  assert.equal(count({ area: 'none' }, [unassigned]), 1);
  assert.equal(count({ area: String(HUST) }, [unassigned]), 0);
});

test('T06: người thực hiện, tự động, phương thức, thùng, thùng đã xoá', () => {
  assert.equal(count({ actor: '5' }), 1);
  assert.equal(count({ actor: 'auto' }), 2);
  assert.equal(count({ actor: '9' }), 0);
  assert.equal(count({ method: 'MANUAL' }), 1);
  assert.equal(count({ method: 'MANUAL,BUTTON' }), 1);
  assert.equal(count({ bin: '2' }), 2);
  assert.equal(count({}, [{ ...A, bin_status: 'DELETED' }]), 0);
  const confirmed = ev(8, { confirmed_by: 4 });
  assert.equal(count({ actor: '4' }, [confirmed]), 1);
});

test('T06: ranh giới ngày theo giờ VN', () => {
  const lateYesterday = ev(9, { collected_at: new Date('2026-12-22T16:59:59.999Z') }); // 23:59:59.999 ngày 22
  const midnight = ev(10, { collected_at: new Date('2026-12-22T17:00:00.000Z') });     // 00:00 ngày 23
  assert.equal(count({ preset: 'today' }, [lateYesterday, midnight]), 1);
  assert.equal(count({ preset: 'yesterday' }, [lateYesterday, midnight]), 1);
});

test('T06: kỳ rỗng -> 0 lượt, các ngày vẫn liệt kê đủ để lấp 0', () => {
  const p = resolvePeriod({ preset: '7d' }, now, TZ);
  assert.equal(events.filter((e) => eventMatches(e, f({ preset: 'custom', from: '2026-11-01', to: '2026-11-07' }))).length, 0);
  assert.equal(listDays(p, TZ).length, 7);
});

test('bộ lọc sai -> FilterError tiếng Việt', () => {
  assert.throws(() => f({ source: 'xyz' }), FilterError);
  assert.throws(() => f({ area: 'abc' }), FilterError);
  assert.throws(() => f({ method: 'FOO' }), FilterError);
  assert.throws(() => f({ preset: 'custom' }), FilterError);
  assert.equal(parseCollectionFilter({}, now, TZ).source, 'real'); // mặc định nguồn thật
});

test('buildCollectionWhere: dịch chỉ số tham số theo startIdx và khớp tham số', () => {
  const q = buildCollectionWhere(f({ area: '2', bin: '7', actor: 'auto', method: 'BUTTON,MANUAL', source: 'both' }), 1);
  assert.deepEqual(q.params.slice(2), [2, 7, ['BUTTON', 'MANUAL'], ['REAL', 'SIMULATED']]);
  assert.match(q.sql, /e\.collected_at >= \$1 AND e\.collected_at < \$2/);
  assert.match(q.sql, /= \$3/);
  assert.match(q.sql, /e\.bin_id = \$4/);
  assert.match(q.sql, /e\.methods && \$5::text\[\]/);
  assert.match(q.sql, /ANY\(\$6::text\[\]\)/);
  assert.match(q.sql, /COALESCE\(e\.user_id, e\.confirmed_by\) IS NULL/);
  const shifted = buildCollectionWhere(f({ area: 'none' }), 4);
  assert.match(shifted.sql, /e\.collected_at >= \$4 AND e\.collected_at < \$5/);
  assert.match(shifted.sql, /ANY\(\$6::text\[\]\)/);
  assert.equal(shifted.params.length, 3);
  assert.match(shifted.sql, /b\.status <> 'DELETED'/);
});

test('hour: ranh giới 23h -> 0h theo giờ VN, hợp lệ 0-23', () => {
  const at2359 = ev(20, { collected_at: new Date('2026-12-23T16:59:59.999Z') }); // 23:59:59.999 VN
  const at0000 = ev(21, { collected_at: new Date('2026-12-20T17:00:00.000Z') }); // 00:00 VN ngày 21
  const at0000Today = ev(22, { collected_at: new Date('2026-12-22T17:00:00.000Z') }); // 00:00 VN ngày 23
  const rows = [at2359, at0000Today];
  assert.equal(count({ hour: '23' }, rows), 1);
  assert.equal(count({ hour: '0' }, rows), 1);
  assert.equal(count({ hour: '0', preset: '7d' }, [at0000]), 1);
  assert.equal(count({ hour: '1' }, rows), 0);
  assert.equal(count({}, rows), 2);
  assert.throws(() => f({ hour: '24' }), FilterError);
  assert.throws(() => f({ hour: 'x' }), FilterError);
});

test('hour: cùng một WHERE cho nhật ký, xuất file và thống kê', () => {
  const w = buildCollectionWhere(f({ hour: '7' }), 1);
  assert.match(w.sql, /extract\(hour from e\.collected_at AT TIME ZONE \$\d+\)::int = \$\d+/);
  assert.ok(w.params.includes(TZ) && w.params.includes(7));
  assert.equal(buildCollectionWhere(f({}), 1).sql.includes('extract(hour'), false);
});
