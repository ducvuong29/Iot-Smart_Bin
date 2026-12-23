// Logic nghiệp vụ dùng chung cho MQTT và REST: kết nối, cảnh báo, thu gom, tổng hợp trạng thái thùng.
import type pg from 'pg';
import { q, tx } from './db.ts';
import { isOnCampus } from '../../web/lib/campus-boundary.mts';
import { broadcast } from './ws.ts';
import { type BinState, binState, COLLECTION_MERGE_MS, offlineAfterMs, priorityOrder, routeOrder } from './analytics.ts';
import { type BinFilterOpts, filterBins } from './core/bin-filter.ts';
import { type MergeCandidate, planCollection } from './core/collection-merge.ts';
import { buildForecast, selectForecastPoints } from './core/forecast.ts';
import type { Forecast, SourceFilter } from './core/types.ts';

export type Bin = {
  id: number; area_id: number | null; code: string; name: string; lat: number | null; lng: number | null;
  height_cm: number; full_dist_cm: number; warn_pct: number; full_pct: number; period_s: number;
  sample_s: number; change_pct: number; jump_pct: number; confirm_pct: number; tolerance_cm: number; drop_pct: number;
  source: 'REAL' | 'SIMULATED'; status: 'ACTIVE' | 'HIDDEN' | 'DELETED'; created_at: Date;
  deleted_at: Date | null;
  address: string | null; location_note: string | null; location_source: 'GPS' | 'GEOCODE' | 'MANUAL_PIN' | null;
  location_accuracy_m: number | null; location_updated_at: Date | null; location_updated_by: number | null;
};
type AlertType = 'WARN' | 'FULL' | 'OFFLINE' | 'SENSOR_FAULT' | 'DROP';

// Lần liên lạc gần nhất và trạng thái LWT, giữ trong bộ nhớ (LWT là retained nên broker gửi lại khi backend khởi động)
export const lastSeen = new Map<number, number>();
export const lwt = new Map<number, { state: 'online' | 'offline'; at: number }>();

export async function loadLastSeen() {
  const rows = await q<{ bin_id: number; t: Date }>('SELECT bin_id, max(received_at) AS t FROM telemetry GROUP BY bin_id');
  for (const r of rows) lastSeen.set(r.bin_id, r.t.getTime());
}

export function connection(bin: Bin, now = Date.now()): 'ONLINE' | 'OFFLINE' | 'UNKNOWN' {
  const seen = lastSeen.get(bin.id);
  const will = lwt.get(bin.id);
  if (seen === undefined) return will?.state === 'offline' ? 'OFFLINE' : 'UNKNOWN';
  if (will?.state === 'offline' && will.at >= seen) return 'OFFLINE';
  return now - seen > offlineAfterMs(bin.period_s) ? 'OFFLINE' : 'ONLINE';
}

export const getBinByCode = async (code: string) =>
  (await q<Bin>("SELECT * FROM bins WHERE code = $1 AND status <> 'DELETED'", [code]))[0];
export const getBin = async (id: number) => (await q<Bin>("SELECT * FROM bins WHERE id = $1 AND status <> 'DELETED'", [id]))[0];

// ---------- Cảnh báo ----------
// Số và giờ dạng Việt Nam cho phần chi tiết cảnh báo
export const num1 = (x: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
export const clock = (t: Date | number) =>
  new Date(t).toLocaleTimeString('vi-VN', { timeZone: process.env.TZ_NAME || 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit' });

// detail: số liệu gây ra cảnh báo (giữ của lần đầu khi cảnh báo còn mở)
export async function openAlert(bin: Bin, type: AlertType, detail: string | null = null) {
  const [alert] = await q(
    `INSERT INTO alerts (bin_id, type, detail) VALUES ($1, $2, $3)
     ON CONFLICT (bin_id, type) WHERE resolved_at IS NULL DO NOTHING RETURNING *`, [bin.id, type, detail]);
  if (alert) {
    console.log(`[canh bao] ${bin.code}: ${type}`);
    broadcast({ type: 'alert', alert: { ...alert, bin_code: bin.code, bin_name: bin.name } });
  }
}

export async function resolveAlerts(binId: number, types: AlertType[], userId: number | null = null) {
  const rows = await q(
    `UPDATE alerts SET resolved_at = now(), resolved_by = $3
     WHERE bin_id = $1 AND type = ANY($2) AND resolved_at IS NULL RETURNING id`, [binId, types, userId]);
  if (rows.length) broadcast({ type: 'changed', bin_id: binId });
}

// Đánh giá lại cảnh báo mức đầy và lỗi cảm biến theo các mẫu mới nhất (lúc nắp đóng)
export async function evaluateAlerts(bin: Bin) {
  const recent = await q<{ quality: string; fill_pct: number | null; distance_cm: number | null; measured_at: Date }>(
    `SELECT quality, fill_pct, distance_cm, measured_at FROM telemetry WHERE bin_id = $1 AND NOT lid_open
     ORDER BY measured_at DESC LIMIT 3`, [bin.id]);
  if (recent.length === 3 && recent.every((r) => r.quality === 'SUSPECT')) {
    const values = [...recent].reverse().map((r) => `${clock(r.measured_at)}: ${r.distance_cm === null ? 'không có tiếng vọng' : num1(r.distance_cm) + ' cm'}`);
    await openAlert(bin, 'SENSOR_FAULT', `3 lần đo liên tiếp không hợp lệ khi nắp đóng (${values.join('; ')}). ` +
      `Hợp lệ khi đo được và không gần cảm biến hơn ${num1(bin.full_dist_cm - bin.tolerance_cm)} cm`);
  }
  if (recent[0]?.quality === 'OK') await resolveAlerts(bin.id, ['SENSOR_FAULT']);

  const fill = await latestOkFill(bin.id);
  if (fill === null) return;
  if (fill >= bin.full_pct) {
    await openAlert(bin, 'FULL');
    await resolveAlerts(bin.id, ['WARN']);
  } else if (fill >= bin.warn_pct) {
    await openAlert(bin, 'WARN');
    await resolveAlerts(bin.id, ['FULL']);
  } else {
    await resolveAlerts(bin.id, ['WARN', 'FULL']);
  }
}

async function latestOkFill(binId: number) {
  const [row] = await q<{ fill_pct: number }>(
    `SELECT fill_pct FROM telemetry WHERE bin_id = $1 AND quality = 'OK' AND NOT lid_open AND fill_pct IS NOT NULL
     ORDER BY measured_at DESC LIMIT 1`, [binId]);
  return row?.fill_pct ?? null;
}

// ---------- Thu gom ----------
// Một lần thu gom có thể được báo bởi cả nút, ứng dụng và mức đầy giảm: gộp các ghi nhận cách nhau < 10 phút.
export async function recordCollection(bin: Bin, method: 'AUTO_DETECT' | 'BUTTON' | 'MANUAL', at: Date,
  fillBefore: number | null, fillAfter: number | null, userId: number | null = null) {
  const result = await tx((client) => saveCollection(client, bin, method, at, fillBefore, fillAfter, userId));
  if (result.created) {
    console.log(`[thu gom] ${bin.code}: ${method}`);
    broadcast({ type: 'changed', bin_id: bin.id });
  }
  return result;
}

export async function saveCollection(c: pg.PoolClient, bin: Pick<Bin, 'id'>, method: 'AUTO_DETECT' | 'BUTTON' | 'MANUAL',
  at: Date, fillBefore: number | null, fillAfter: number | null, userId: number | null, since: Date | null = null,
  link: { taskId?: number | null; tripId?: number | null } = {}) {
  await c.query('SELECT pg_advisory_xact_lock($1)', [bin.id]);
  const candidates = (await c.query<MergeCandidate>(
    `SELECT id, collected_at, methods, fill_after, user_id, confirmed_by FROM collection_events WHERE bin_id = $1
     AND collected_at BETWEEN $2::timestamptz - make_interval(secs => $3::float8 / 1000)
                          AND $2::timestamptz + make_interval(secs => $3::float8 / 1000)
     AND ($4::timestamptz IS NULL OR collected_at >= $4)
     ORDER BY collected_at, id LIMIT 5`, [bin.id, at, COLLECTION_MERGE_MS, since])).rows;
  const plan = planCollection(candidates, { at, method, fillAfter, userId }, { windowMs: COLLECTION_MERGE_MS, since });
  if (plan.action === 'merge') {
    const p = plan.patch;
    const event = (await c.query(
      `UPDATE collection_events SET fill_after = $2, methods = $3::text[], user_id = $4, confirmed_by = $5,
         task_id = COALESCE(task_id, $6::int), trip_id = COALESCE(trip_id, $7::int) WHERE id = $1 RETURNING *`,
      [plan.target_id, p.fill_after, p.methods, p.user_id, p.confirmed_by, link.taskId ?? null, link.tripId ?? null])).rows[0];
    // Lượt gộp vẫn là một lần thu: đóng cảnh báo đầy/giảm đang mở như lượt mới
    await c.query(`UPDATE alerts SET resolved_at = now(), resolved_by = $2
      WHERE bin_id = $1 AND type IN ('WARN', 'FULL', 'DROP') AND resolved_at IS NULL`, [bin.id, userId]);
    return { event, created: false };
  }
  const before = fillBefore ?? (await c.query(
    `SELECT fill_pct FROM telemetry WHERE bin_id = $1 AND quality = 'OK' AND NOT lid_open AND fill_pct IS NOT NULL
     AND measured_at <= $2 ORDER BY measured_at DESC LIMIT 1`, [bin.id, at])).rows[0]?.fill_pct ?? null;
  // Ảnh chụp khu vực/địa chỉ/toạ độ/nguồn của thùng tại lúc ghi nhận: đổi tên hay chuyển khu vực sau này không làm đổi lịch sử
  const event = (await c.query(
    `INSERT INTO collection_events (bin_id, user_id, collected_at, fill_before, fill_after, method, methods, task_id, trip_id,
       area_id, area_name, address, lat, lng, source, snapshot_at)
     SELECT b.id, $2::int, $3::timestamptz, $4::real, $5::real, $6::text, $7::text[], $8::int, $9::int,
            b.area_id, a.name, b.address, b.lat, b.lng, b.source, now()
     FROM bins b LEFT JOIN areas a ON a.id = b.area_id WHERE b.id = $1 RETURNING *`,
    [bin.id, userId, at, before, fillAfter, method, plan.methods, link.taskId ?? null, link.tripId ?? null])).rows[0];
  await c.query(`UPDATE alerts SET resolved_at = now(), resolved_by = $2
    WHERE bin_id = $1 AND type IN ('WARN', 'FULL', 'DROP') AND resolved_at IS NULL`, [bin.id, userId]);
  return { event, created: true };
}

// ---------- Tổng hợp trạng thái ----------
export type BinSummary = Omit<Bin, 'location_updated_by'> & {
  area_name: string | null; has_photo: boolean; fill_pct: number | null; fill_at: Date | null; awaiting_reading: boolean;
  last_seen: Date | null; lid_open: boolean | null; last_quality: string | null; last_collected_at: Date | null;
  last_collected_pct: number | null; full_since: Date | null;
  connection: string; state: BinState; needs_collection: boolean; rate_pct_h: number | null; eta: number | null;
  forecast: Forecast; open_alerts: AlertType[];
};

export async function binSummaries(opts: {
  includeHidden?: boolean; id?: number; area?: number | 'none' | null; source?: SourceFilter;
} = {}): Promise<BinSummary[]> {
  const sources = opts.source === 'real' ? ['REAL'] : opts.source === 'sim' ? ['SIMULATED'] : ['REAL', 'SIMULATED'];
  const rows = await q(
    `SELECT b.*, a.name AS area_name, lo.fill_pct, lo.measured_at AS fill_at,
            ls.received_at AS last_seen, ls.lid_open, ls.quality AS last_quality, lc.collected_at AS last_collected_at,
            lc.fill_before - lc.fill_after AS last_collected_pct, fs.full_since,
            EXISTS (SELECT 1 FROM bin_photos p WHERE p.bin_id = b.id) AS has_photo,
            COALESCE((SELECT array_agg(type) FROM alerts WHERE bin_id = b.id AND resolved_at IS NULL), '{}') AS open_alerts
     FROM bins b
     LEFT JOIN areas a ON a.id = b.area_id
     LEFT JOIN LATERAL (SELECT fill_pct, measured_at FROM telemetry
       WHERE bin_id = b.id AND quality = 'OK' AND NOT lid_open AND fill_pct IS NOT NULL
       ORDER BY measured_at DESC LIMIT 1) lo ON true
     LEFT JOIN LATERAL (SELECT received_at, lid_open, quality FROM telemetry
       WHERE bin_id = b.id ORDER BY received_at DESC LIMIT 1) ls ON true
     -- Lần thu gần nhất; nút/web không có mức sau thu thì lấy mẫu OK đầu tiên sau lúc thu
     LEFT JOIN LATERAL (SELECT c.collected_at, c.fill_before, COALESCE(c.fill_after, (SELECT fill_pct FROM telemetry
         WHERE bin_id = b.id AND quality = 'OK' AND NOT lid_open AND fill_pct IS NOT NULL AND measured_at > c.collected_at
         ORDER BY measured_at LIMIT 1)) AS fill_after
       FROM collection_events c WHERE c.bin_id = b.id ORDER BY c.collected_at DESC LIMIT 1) lc ON true
     -- Lần đầu đạt ngưỡng đầy trong chu kỳ hiện tại: mẫu OK đầu tiên của chuỗi liên tục >= ngưỡng sau lần thu và sau lần dưới ngưỡng cuối
     LEFT JOIN LATERAL (SELECT min(t.measured_at) AS full_since FROM telemetry t
       WHERE lo.fill_pct >= b.full_pct AND t.bin_id = b.id AND t.quality = 'OK' AND NOT t.lid_open AND t.fill_pct >= b.full_pct
         AND t.measured_at > GREATEST(COALESCE(lc.collected_at, '-infinity'), COALESCE((SELECT max(measured_at) FROM telemetry
           WHERE bin_id = b.id AND quality = 'OK' AND NOT lid_open AND fill_pct < b.full_pct), '-infinity'))) fs ON true
     WHERE ($1 OR b.status = 'ACTIVE') AND b.status <> 'DELETED' AND ($2::int IS NULL OR b.id = $2)
       AND ($3::text IS NULL OR ($3 = 'none' AND b.area_id IS NULL) OR b.area_id::text = $3)
       AND b.source = ANY($4::text[])
     ORDER BY b.code`,
    [opts.includeHidden ?? false, opts.id ?? null, opts.area === null || opts.area === undefined ? null : String(opts.area), sources]);

  const now = Date.now();
  return Promise.all(rows.map(async (r: any) => {
    // Sau thu gom mà chưa có mẫu mới thì CHƯA có số đo: fill_pct = null (không hiển thị 0% tạm), trạng thái tính như 0%
    const awaiting = !!(r.last_collected_at && (!r.fill_at || r.last_collected_at > r.fill_at));
    const fill: number | null = awaiting ? null : r.fill_pct;
    const since = new Date(Math.max(now - 86_400_000, r.last_collected_at?.getTime() ?? 0));
    const samples = (await q<{ measured_at: Date; fill_pct: number | null; quality: string; lid_open: boolean }>(
      `SELECT measured_at, fill_pct, quality, lid_open FROM telemetry
       WHERE bin_id = $1 AND quality = 'OK' AND NOT lid_open AND fill_pct IS NOT NULL AND measured_at > $2
       ORDER BY measured_at`, [r.id, since])).map((p) => ({ t: p.measured_at.getTime(), fill: p.fill_pct, quality: p.quality, lid_open: p.lid_open }));
    const points = selectForecastPoints(samples, r.last_collected_at?.getTime() ?? null, now);
    const forecast = buildForecast({ samples: points, fill, awaiting, fullPct: r.full_pct, periodS: r.period_s, now });
    const conn = connection(r, now);
    const state = binState(awaiting ? 0 : fill, r.warn_pct, r.full_pct, conn);
    const { location_updated_by: _by, ...bin } = r;
    return {
      ...bin, fill_pct: fill, awaiting_reading: awaiting, connection: conn, forecast,
      last_collected_pct: r.last_collected_pct === null ? null : Math.round(r.last_collected_pct),
      state, needs_collection: state === 'FULL' || state === 'WARN',
      rate_pct_h: forecast.rate_pct_h, eta: forecast.eta,
    };
  }));
}

// Ưu tiên thu gom trên TOÀN BỘ thùng khớp bộ lọc (không cắt theo khuôn viên/khung nhìn); thùng thiếu toạ độ vẫn nằm trong items
export async function priority(start: { lat: number; lng: number } | null, opts: BinFilterOpts = {}) {
  const bins = filterBins(await binSummaries({ area: opts.area, source: opts.source }), opts);
  const items = priorityOrder(bins);
  const route = routeOrder(start, items.filter((b) => (b.state === 'FULL' || b.state === 'WARN') && b.lat !== null && b.lng !== null));
  return { items, route, missing_location: items.filter((b) => b.lat === null || b.lng === null) };
}

// Khu vực "Đại học Bách khoa Hà Nội": tạo nếu chưa có, gán cho thùng CHƯA có khu vực mà toạ độ nằm trong khuôn viên. Chạy lại an toàn.
export const HUST_AREA_NAME = 'Đại học Bách khoa Hà Nội';
export async function ensureHustArea() {
  const [found] = await q<{ id: number }>('SELECT id FROM areas WHERE lower(name) = lower($1) ORDER BY id LIMIT 1', [HUST_AREA_NAME]);
  const unassigned = await q<{ id: number; lat: number; lng: number }>(
    `SELECT id, lat, lng FROM bins WHERE area_id IS NULL AND status <> 'DELETED' AND lat IS NOT NULL AND lng IS NOT NULL`);
  const inside = unassigned.filter((b) => isOnCampus(b.lat, b.lng)).map((b) => b.id);
  const areaId = found?.id ?? (await q<{ id: number }>(
    `INSERT INTO areas (name, description, center_lat, center_lng, zoom) VALUES ($1, 'Khuôn viên HUST', 21.0049, 105.8445, 16) RETURNING id`,
    [HUST_AREA_NAME]))[0].id;
  if (inside.length) await q('UPDATE bins SET area_id = $1 WHERE id = ANY($2) AND area_id IS NULL', [areaId, inside]);
}
