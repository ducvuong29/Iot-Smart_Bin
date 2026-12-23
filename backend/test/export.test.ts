// T05/T06 (phần xuất file và nhật ký): CSV, XLSX, và nhật ký = xuất file = phân trang cùng một bộ lọc
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import type { CollectionRow } from '../../web/lib/api-types.mts';
import { type FilterableEvent, buildCollectionWhere, eventMatches, parseCollectionFilter } from '../src/core/collection-filter.ts';
import { countQuery, filterEcho, rowFromDb, rowsQuery } from '../src/core/collection-query.ts';
import { exportColumns, formatLocal, rowToCells, toCsv } from '../src/core/export-csv.ts';
import { buildXlsx, colLetter } from '../src/core/export-xlsx.ts';

const TZ = 'Asia/Ho_Chi_Minh';
const now = new Date('2026-12-23T03:00:00Z');

const row = (o: Partial<CollectionRow> = {}): CollectionRow => ({
  id: 1, bin_id: 1, bin_code: 'B01', bin_name: 'Thùng "A", cổng Đại Cồ Việt', collected_at: '2026-12-22T17:30:00.000Z',
  area_id: 1, area_name: 'Bách Khoa', address: 'Số 1, Đại Cồ Việt', lat: 21.005, lng: 105.843, source: 'REAL', snapshot: 'RECORDED',
  method: 'AUTO_DETECT', methods: ['AUTO_DETECT'], actor_id: null, actor_name: null, fill_before: 91.5, fill_after: null,
  verification: 'PENDING', fill_after_source: null, task_id: null, trip_id: null, has_task_photos: false, review_note: null, ...o,
});

test('CSV: BOM, CRLF, nháy kép/dấu phẩy/xuống dòng, chống công thức', () => {
  const csv = toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['l1\nl2', '=cmd|calc'], ['+1', '@x'], [5, null]]);
  assert.ok(csv.startsWith('﻿a,b\r\n'));
  assert.ok(csv.includes('"x,y","say ""hi"""\r\n'));
  assert.ok(csv.includes('"l1\nl2",\'=cmd|calc\r\n'));
  assert.ok(csv.includes("'+1,'@x\r\n"));
  assert.ok(csv.endsWith('5,\r\n'));
});

test('dòng xuất: Chờ xác minh, không gán tên cho tự phát hiện, bản ghi cũ gắn cờ, giờ VN', () => {
  const c = rowToCells(row(), TZ);
  assert.equal(c.length, exportColumns.length);
  assert.equal(c[1], '23/12/2026 00:30:00');
  assert.equal(c[2], '2026-12-22T17:30:00.000Z');
  assert.equal(c[15], 'Chờ xác minh');
  assert.ok(String(c[12]).startsWith('Tự động'));
  assert.equal(c[16], 'Đã lưu');
  const legacy = rowToCells(row({ snapshot: 'LEGACY', verification: 'VERIFIED', fill_after: 10, actor_name: 'Lan' }), TZ);
  assert.equal(legacy[15], 'Đã xác minh');
  assert.equal(legacy[16], 'Bản ghi cũ thiếu dữ liệu');
  assert.equal(legacy[12], 'Lan');
});

test('rowFromDb: mức sau lấy từ mẫu kế tiếp; thiếu cả hai -> PENDING; bản ghi cũ giữ cờ LEGACY', () => {
  const base = { id: 1, bin_id: 1, bin_code: 'B', bin_name: 'N', collected_at: new Date(), method: 'BUTTON', methods: [], source: 'REAL', snapshot: 'LEGACY', fill_before: 90.00001 };
  const a = rowFromDb({ ...base, fill_after: null, next_fill: 12.34 });
  assert.equal(a.verification, 'VERIFIED'); assert.equal(a.fill_after, 12.3); assert.equal(a.fill_after_source, 'NEXT_SAMPLE');
  assert.equal(a.fill_before, 90); assert.deepEqual(a.methods, ['BUTTON']); assert.equal(a.snapshot, 'LEGACY');
  const b = rowFromDb({ ...base, fill_after: null, next_fill: null });
  assert.equal(b.verification, 'PENDING'); assert.equal(b.fill_after, null);
  assert.equal(rowFromDb({ ...base, fill_after: 0, next_fill: 50 }).fill_after_source, 'EVENT');
});

test('XLSX: giải nén bằng fflate, 2 sheet, XML đúng, tiếng Việt và số giữ nguyên', () => {
  const rows = [['Thùng <A> & "B"', 12.5, null], ['Đường Trần Đại Nghĩa', 0, 'ghi chú']];
  const bytes = buildXlsx([
    { name: 'Nhật ký', columns: ['Tên', 'Số', 'Ghi chú'], rows },
    { name: 'Bộ lọc/Bad:Name', columns: ['Mục', 'Giá trị'], rows: [['k', 'v']] },
  ]);
  const z = unzipSync(bytes);
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
    assert.ok(z[f], f);
    assert.ok(strFromU8(z[f]).startsWith('<?xml'), f);
  }
  const wb = strFromU8(z['xl/workbook.xml']);
  assert.equal((wb.match(/<sheet /g) ?? []).length, 2);
  assert.ok(wb.includes('name="Nhật ký"'));
  assert.ok(wb.includes('name="Bộ lọc Bad Name"'));
  const s1 = strFromU8(z['xl/worksheets/sheet1.xml']);
  assert.ok(s1.includes('Thùng &lt;A&gt; &amp; &quot;B&quot;'));
  assert.ok(s1.includes('Đường Trần Đại Nghĩa'));
  assert.ok(s1.includes('<c r="B2"><v>12.5</v></c>'));
  assert.ok(s1.includes('<c r="B3"><v>0</v></c>'));
  assert.ok(!s1.includes('r="C2"'));      // null -> ô trống
  assert.ok(s1.includes('<c r="A1" s="1" t="inlineStr">')); // tiêu đề in đậm
  // cân bằng thẻ: mọi <row> đều đóng
  assert.equal((s1.match(/<row /g) ?? []).length, (s1.match(/<\/row>/g) ?? []).length);
  assert.equal(colLetter(0), 'A'); assert.equal(colLetter(25), 'Z'); assert.equal(colLetter(26), 'AA');
});

test('XLSX: ký tự điều khiển bị bỏ để XML hợp lệ', () => {
  const z = unzipSync(buildXlsx([{ name: 'S', columns: ['a'], rows: [['x\u0001y']] }]));
  assert.ok(strFromU8(z['xl/worksheets/sheet1.xml']).includes('>xy<'));
});

// ---- T06: nhật ký = xuất file = phân trang ----
const f = (q: Record<string, unknown>) => parseCollectionFilter({ preset: '7d', ...q }, now, TZ);

test('T06: danh sách và xuất file cùng WHERE và cùng tham số; trang đi sau tham số lọc', () => {
  const flt = f({ area: '1', actor: '5', method: 'MANUAL,BUTTON', source: 'both' });
  const w = buildCollectionWhere(flt, 1);
  const c = countQuery(flt), l1 = rowsQuery(flt, 25, 0), l2 = rowsQuery(flt, 25, 25), ex = rowsQuery(flt, 200000, 0);
  for (const qy of [c, l1, l2, ex]) assert.ok(qy.sql.includes(`WHERE ${w.sql}`));
  assert.deepEqual(l2.params.slice(0, w.params.length), w.params);
  assert.deepEqual(l2.params.slice(-2), [25, 25]);
  assert.ok(l1.sql.includes('ORDER BY e.collected_at DESC, e.id DESC LIMIT $'));
  assert.deepEqual(c.params, w.params);
});

test('T06: ghép các trang 25 và 50 (mới nhất trước) == xuất file == tổng', () => {
  const base = new Date('2026-12-23T01:00:00Z').getTime();
  const events: (FilterableEvent & { id: number })[] = Array.from({ length: 130 }, (_, i) => ({
    id: i + 1, bin_id: 1 + (i % 4), bin_status: i % 17 === 0 ? 'DELETED' : 'ACTIVE', bin_area_id: i % 3 === 0 ? 2 : 1, bin_source: i % 5 === 0 ? 'SIMULATED' : 'REAL',
    collected_at: base - i * 3 * 3_600_000, snapshot_at: i % 7 === 0 ? null : base, area_id: i % 3 === 0 ? 2 : 1,
    source: i % 5 === 0 ? 'SIMULATED' : 'REAL', user_id: i % 4 === 0 ? 7 : null, confirmed_by: null, methods: [i % 2 ? 'BUTTON' : 'AUTO_DETECT'],
  }));
  const flt = f({ preset: '30d', area: '1' });
  const matched = events.filter((e) => eventMatches(e, flt)).sort((a, b) => +b.collected_at - +a.collected_at || b.id - a.id);
  const pages = (size: number) => {
    const out: number[] = [];
    for (let p = 1; (p - 1) * size < matched.length; p++) out.push(...matched.slice((p - 1) * size, p * size).map((e) => e.id));
    return out;
  };
  const exported = matched.map((e) => e.id);
  assert.ok(matched.length > 25);
  assert.deepEqual(pages(25), exported);
  assert.deepEqual(pages(50), exported);
  assert.equal(exported.length, matched.length);
});

test('T06: sheet Bộ lọc ghi khoảng thời gian theo ngày giờ VN và tổng số dòng', () => {
  const echo = filterEcho(f({ preset: 'custom', from: '2026-12-01', to: '2026-12-07', area: 'none', actor: 'auto' }), {}, 42, 40, true, now, formatLocal);
  const m = new Map(echo.map(([k, v]) => [k, v]));
  assert.equal(m.get('Khoảng thời gian'), '2026-12-01 đến 2026-12-07');
  assert.equal(m.get('Số ngày'), 7);
  assert.equal(m.get('Múi giờ'), TZ);
  assert.equal(m.get('Khu vực'), 'Chưa gán khu vực');
  assert.equal(m.get('Tổng số lượt khớp bộ lọc'), 42);
  assert.equal(m.get('Bị cắt bớt do giới hạn'), 'Có');
  assert.equal(m.get('Thời điểm xuất (giờ VN)'), '23/12/2026 10:00:00');
});
