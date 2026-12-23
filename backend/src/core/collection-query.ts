// SQL và chuyển dòng của nhật ký thu gom. Danh sách, chi tiết, xuất file DÙNG CHUNG một mệnh đề WHERE (buildCollectionWhere).
import type { CollectionRow } from '../../../web/lib/api-types.mts';
import { type CollectionFilter, buildCollectionWhere } from './collection-filter.ts';
import { verificationOf } from './collection-merge.ts';

// Bản ghi cũ (snapshot_at NULL) lấy vị trí hiện tại của thùng và được gắn cờ LEGACY
const SNAP = (col: string, bcol: string) => `CASE WHEN e.snapshot_at IS NULL THEN ${bcol} ELSE e.${col} END`;
export const SELECT_SQL = `SELECT e.id, e.bin_id, b.code AS bin_code, b.name AS bin_name, e.collected_at,
  ${SNAP('area_id', 'b.area_id')} AS area_id, ${SNAP('area_name', 'a.name')} AS area_name,
  ${SNAP('address', 'b.address')} AS address, ${SNAP('lat', 'b.lat')} AS lat, ${SNAP('lng', 'b.lng')} AS lng,
  COALESCE(e.source, b.source) AS source, CASE WHEN e.snapshot_at IS NULL THEN 'LEGACY' ELSE 'RECORDED' END AS snapshot,
  e.method, e.methods, COALESCE(e.user_id, e.confirmed_by) AS actor_id, u.name AS actor_name,
  e.fill_before, e.fill_after, ns.fill_pct AS next_fill, e.task_id, e.trip_id,
  COALESCE(t.clean_photo IS NOT NULL OR t.disposal_photo IS NOT NULL, false) AS has_task_photos, t.review_note
FROM collection_events e
JOIN bins b ON b.id = e.bin_id
LEFT JOIN areas a ON a.id = b.area_id
LEFT JOIN users u ON u.id = COALESCE(e.user_id, e.confirmed_by)
LEFT JOIN collection_tasks t ON t.id = e.task_id
LEFT JOIN LATERAL (
  SELECT m.fill_pct FROM telemetry m
  WHERE m.bin_id = e.bin_id AND m.measured_at > e.collected_at AND m.quality = 'OK' AND NOT m.lid_open AND m.fill_pct IS NOT NULL
  ORDER BY m.measured_at LIMIT 1
) ns ON e.fill_after IS NULL`;

const ORDER = 'ORDER BY e.collected_at DESC, e.id DESC';
export type Q = { sql: string; params: unknown[] };

const FROM_WHERE = (f: CollectionFilter) => {
  const w = buildCollectionWhere(f, 1);
  return { where: w.sql, params: w.params };
};

export function countQuery(f: CollectionFilter): Q {
  const { where, params } = FROM_WHERE(f);
  return { sql: `SELECT count(*)::int AS n FROM collection_events e JOIN bins b ON b.id = e.bin_id WHERE ${where}`, params };
}

// limit/offset đi sau các tham số của bộ lọc
export function rowsQuery(f: CollectionFilter, limit: number, offset: number): Q {
  const { where, params } = FROM_WHERE(f);
  const n = params.length;
  return { sql: `${SELECT_SQL} WHERE ${where} ${ORDER} LIMIT $${n + 1} OFFSET $${n + 2}`, params: [...params, limit, offset] };
}

export const detailQuery = (id: number): Q => ({
  sql: `${SELECT_SQL} WHERE e.id = $1 AND b.status <> 'DELETED'`, params: [id],
});

const r1 = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

export function rowFromDb(d: Record<string, any>): CollectionRow {
  const v = verificationOf(r1(d.fill_after), r1(d.next_fill));
  return {
    id: d.id, bin_id: d.bin_id, bin_code: d.bin_code, bin_name: d.bin_name, collected_at: new Date(d.collected_at).toISOString(),
    area_id: d.area_id ?? null, area_name: d.area_name ?? null, address: d.address ?? null, lat: d.lat ?? null, lng: d.lng ?? null,
    source: d.source, snapshot: d.snapshot, method: d.method, methods: d.methods?.length ? d.methods : [d.method],
    actor_id: d.actor_id ?? null, actor_name: d.actor_name ?? null,
    fill_before: r1(d.fill_before), fill_after: v.fill_after, verification: v.verification, fill_after_source: v.fill_after_source,
    task_id: d.task_id ?? null, trip_id: d.trip_id ?? null, has_task_photos: !!d.has_task_photos, review_note: d.review_note ?? null,
  };
}

export const clampPage = (page: unknown, size: unknown) => ({
  page: Math.max(1, Math.floor(Number(page)) || 1),
  pageSize: Math.min(200, Math.max(1, Math.floor(Number(size)) || 25)),
});

export type EchoLabels = { area?: string | null; bin?: string | null; actor?: string | null };

// Sheet "Bộ lọc": bộ lọc đã dùng, khoảng thời gian theo NGÀY GIỜ VN, tổng số dòng, thời điểm xuất
export function filterEcho(f: CollectionFilter, labels: EchoLabels, total: number, exported: number, truncated: boolean, now: Date, formatLocal: (d: Date, tz: string) => string): (string | number)[][] {
  const p = f.period;
  const src = { real: 'Thật', sim: 'Mô phỏng', both: 'Cả hai' }[f.source];
  const mm = (m: string) => (m === 'AUTO_DETECT' ? 'Tự phát hiện' : m === 'BUTTON' ? 'Nút trên thùng' : 'Xác nhận tay');
  const rows: (string | number)[][] = [
    ['Khoảng thời gian', p.first_day === p.last_day ? p.first_day : `${p.first_day} đến ${p.last_day}`],
    ['Số ngày', p.days], ['Múi giờ', p.tz],
    ['Khu vực', f.area === null ? 'Toàn Hà Nội' : f.area === 'none' ? 'Chưa gán khu vực' : labels.area ?? `#${f.area}`],
    ['Thùng', f.bin === null ? 'Tất cả' : labels.bin ?? `#${f.bin}`],
    ['Người thực hiện', f.actor === null ? 'Tất cả' : f.actor === 'auto' ? 'Tự động (chưa có người xác nhận)' : labels.actor ?? `#${f.actor}`],
    ['Phương thức', f.methods ? f.methods.map(mm).join(', ') : 'Tất cả'],
    ['Nguồn dữ liệu', src],
    ...(f.hour === null ? [] : [['Giờ trong ngày', `${f.hour}h đến ${f.hour + 1}h`]]),
    ['Tổng số lượt khớp bộ lọc', total], ['Số dòng đã xuất', exported],
    ['Bị cắt bớt do giới hạn', truncated ? 'Có' : 'Không'],
    ['Thời điểm xuất (giờ VN)', formatLocal(now, p.tz)],
    ['Ghi chú', 'Tạo bởi Smart Bin Hà Nội. "Chờ xác minh" = chưa có mức sau thu; "Bản ghi cũ thiếu dữ liệu" = lượt thu trước khi hệ thống lưu vị trí lúc thu.'],
  ];
  return rows;
}
