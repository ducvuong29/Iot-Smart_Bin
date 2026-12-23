// Chuyến thu gom (CAP-7 giai đoạn 2): lập từ tuyến đã lên kế hoạch, xác nhận/bỏ qua/báo sự cố từng điểm, tính lại từ vị trí mới.
// Không gửi lệnh MQTT nào từ đường này.
import express, { type Request, type Response } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { pool, q, tx } from '../db.ts';
import { type AuthUser, requireAuth } from '../auth.ts';
import { binSummaries, getBin, saveCollection } from '../state.ts';
import { simCollected } from '../sim.ts';
import { broadcast } from '../ws.ts';
import { PlanFailure, planTrip, type PlanStop } from '../core/route-plan.ts';
import { createOsrmRouter } from '../route.ts';
import {
  applyRecompute, canCancelTrip, canCompleteStop, canRecompute, canStartTrip, canViewTrip, classifyStops, nextTripStatus,
  remainingStops, validateReason, type Check,
} from '../core/trip-flow.ts';
import type { PlanResponse, Unreachable } from '../core/types.ts';
import type { Trip, TripStop } from '../../../web/lib/api-types.mts';

export const tripsApi = express.Router();
const user = (res: Response) => res.locals.user as AuthUser;
const idOf = (v: unknown) => z.coerce.number().int().positive().parse(v);
const router = () => createOsrmRouter(process.env);
const fail = (res: Response, c: Extract<Check, { ok: false }>) => res.status(c.status).json({ error: c.error });

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const createBody = z.object({
  start: point, end: point.optional(), bin_ids: z.array(z.number().int().positive()).min(1, 'Chọn ít nhất một thùng'),
  mode: z.enum(['shortest', 'urgent', 'smart']).default('shortest'), vehicle: z.enum(['car', 'walk', 'cart']).default('car'),
  depot_id: z.number().int().positive().nullable().optional(), assigned_to: z.number().int().positive().nullable().optional(),
  start_label: z.string().trim().max(200).optional(), end_label: z.string().trim().max(200).optional(),
});

// ---------- Đọc chuyến ----------
type TripRow = {
  id: number; status: Trip['status']; mode: Trip['mode']; vehicle: Trip['vehicle']; created_by: number; assigned_to: number | null;
  assigned_name: string | null; start_lat: number; start_lng: number; start_label: string; end_lat: number; end_lng: number;
  end_label: string; depot_id: number | null; plan: PlanResponse | null; created_at: Date; started_at: Date | null; completed_at: Date | null;
};
const TRIP_SQL = `SELECT t.*, u.name AS assigned_name FROM trips t LEFT JOIN users u ON u.id = t.assigned_to`;
type Db = Pick<pg.PoolClient, 'query'>;

async function stopsOf(db: Db, tripId: number) {
  return (await db.query<TripStop & { bin_id: number }>(
    `SELECT id, seq, bin_id, bin_code, bin_name, lat, lng, status, reason, done_at FROM trip_stops WHERE trip_id = $1 ORDER BY seq, id`, [tripId])).rows;
}
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
function toTrip(r: TripRow, stops: TripStop[]): Trip {
  return {
    id: r.id, status: r.status, mode: r.mode, vehicle: r.vehicle, created_by: r.created_by, assigned_to: r.assigned_to,
    assigned_name: r.assigned_name, start: { lat: r.start_lat, lng: r.start_lng, label: r.start_label },
    end: { lat: r.end_lat, lng: r.end_lng, label: r.end_label }, depot_id: r.depot_id, plan: r.plan, stops,
    created_at: iso(r.created_at)!, started_at: iso(r.started_at), completed_at: iso(r.completed_at),
  };
}
async function loadTrip(db: Db, id: number) {
  const row = (await db.query<TripRow>(`${TRIP_SQL} WHERE t.id = $1`, [id])).rows[0];
  return row ? { row, trip: toTrip(row, await stopsOf(db, id)) } : null;
}

// Lập kế hoạch cho các điểm; PlanFailure -> mã lỗi của nó, lỗi khác (OSRM) -> 502 thử lại được
function planError(res: Response, e: unknown) {
  if (e instanceof PlanFailure) return res.status(e.status).json(e.payload);
  console.error('[chuyen di]', (e as Error).message);
  return res.status(502).json({ error: 'Không tìm được đường: máy chủ bản đồ không phản hồi. Thử lại sau.', code: 'ROUTER_UNAVAILABLE', retryable: true });
}

// ---------- Lập chuyến ----------
tripsApi.post('/', async (req: Request, res: Response) => {
  const me = user(res);
  const b = createBody.parse(req.body);
  let end = b.end ?? null;
  let endLabel = b.end_label ?? '';
  if (b.depot_id) {
    const [d] = await q<{ name: string; lat: number; lng: number }>(`SELECT name, lat, lng FROM depots WHERE id = $1 AND active`, [b.depot_id]);
    if (!d) return res.status(400).json({ error: 'Điểm tập kết không tồn tại hoặc đã ngừng dùng' });
    end ??= { lat: d.lat, lng: d.lng };
    endLabel ||= d.name;
  }
  if (!end) return res.status(400).json({ error: 'Cần điểm kết thúc hoặc điểm tập kết' });
  // Nhân viên chỉ tự nhận chuyến của mình; ADMIN giao cho người khác được
  const assignee = me.role === 'COLLECTOR' ? me.id : (b.assigned_to ?? null);
  if (me.role === 'COLLECTOR' && b.assigned_to && b.assigned_to !== me.id) return res.status(403).json({ error: 'Chỉ quản trị viên giao chuyến cho người khác' });
  if (assignee && assignee !== me.id) {
    const [u] = await q(`SELECT id FROM users WHERE id = $1 AND role IN ('ADMIN', 'COLLECTOR')`, [assignee]);
    if (!u) return res.status(400).json({ error: 'Người được giao không hợp lệ' });
  }

  const wanted = new Set(b.bin_ids);
  const summaries = (await binSummaries({ includeHidden: true })).filter((s) => wanted.has(s.id));
  const { usable, unreachable } = classifyStops(b.bin_ids, summaries);
  if (!usable.length) return res.status(400).json({ error: 'Không có thùng nào dùng được để lập chuyến', code: 'NO_STOPS', retryable: false, unreachable });

  let plan: PlanResponse;
  try {
    plan = await planTrip(router(), { start: b.start, end, stops: usable as PlanStop[], mode: b.mode, vehicle: b.vehicle, env: process.env, now: Date.now() });
  } catch (e) { return planError(res, e); }
  plan = { ...plan, unreachable: [...unreachable, ...plan.unreachable] };

  const byId = new Map(usable.map((s) => [s.id, s]));
  const ordered = plan.order.map((id) => byId.get(id)).filter((s) => s !== undefined);
  const tripId = await tx(async (c) => {
    const [t] = (await c.query<{ id: number }>(
      `INSERT INTO trips (mode, vehicle, created_by, assigned_to, start_lat, start_lng, start_label, end_lat, end_lng, end_label,
         depot_id, plan, distance_m, duration_s) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [b.mode, b.vehicle, me.id, assignee, b.start.lat, b.start.lng, b.start_label ?? '', end.lat, end.lng, endLabel, b.depot_id ?? null,
        JSON.stringify(plan), plan.distance_m, plan.duration_s])).rows;
    for (const [i, s] of ordered.entries()) {
      await c.query(`INSERT INTO trip_stops (trip_id, seq, bin_id, bin_code, bin_name, lat, lng) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [t.id, i + 1, s.id, s.code, s.name, s.lat, s.lng]);
    }
    return t.id;
  });
  broadcast({ type: 'trip_changed', id: tripId });
  res.status(201).json((await loadTrip(pool, tripId))!.trip);
});

// ---------- Danh sách / chi tiết ----------
tripsApi.get('/', async (req: Request, res: Response) => {
  const me = user(res);
  const status = z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional().parse(req.query.status);
  const onlyMine = me.role === 'COLLECTOR' || req.query.mine === '1';
  const rows = await q<TripRow>(`${TRIP_SQL} WHERE ($1::text IS NULL OR t.status = $1)
    AND (NOT $2::boolean OR t.assigned_to = $3 OR t.created_by = $3) ORDER BY t.created_at DESC, t.id DESC LIMIT 200`,
    [status ?? null, onlyMine, me.id]);
  const stops = rows.length ? await q<TripStop & { trip_id: number }>(
    `SELECT trip_id, id, seq, bin_id, bin_code, bin_name, lat, lng, status, reason, done_at FROM trip_stops WHERE trip_id = ANY($1) ORDER BY seq, id`,
    [rows.map((r) => r.id)]) : [];
  res.json(rows.map((r) => toTrip(r, stops.filter((s) => s.trip_id === r.id))));
});

const dbq: Db = pool;
async function ownTrip(req: Request, res: Response) {
  const found = await loadTrip(dbq, idOf(req.params.id));
  if (!found || !canViewTrip(found.row, user(res))) { res.status(404).json({ error: 'Không có chuyến này' }); return null; }
  return found;
}

tripsApi.get('/:id', async (req, res) => {
  const found = await ownTrip(req, res);
  if (found) res.json(found.trip);
});

// ---------- Bắt đầu / huỷ / giao lại ----------
tripsApi.post('/:id/start', async (req, res) => {
  const found = await ownTrip(req, res);
  if (!found) return;
  const c = canStartTrip(found.row, user(res));
  if (!c.ok) return fail(res, c);
  const started = await q(`UPDATE trips SET status = 'IN_PROGRESS', started_at = now(), updated_at = now() WHERE id = $1 AND status = 'PLANNED' RETURNING id`, [found.row.id]);
  if (!started.length) return res.status(409).json({ error: 'Chỉ bắt đầu được chuyến đang ở trạng thái đã lập' });
  broadcast({ type: 'trip_changed', id: found.row.id });
  res.json((await loadTrip(dbq, found.row.id))!.trip);
});

tripsApi.post('/:id/cancel', async (req, res) => {
  const found = await ownTrip(req, res);
  if (!found) return;
  const c = canCancelTrip(found.row, user(res));
  if (!c.ok) return fail(res, c);
  const cancelled = await q(`UPDATE trips SET status = 'CANCELLED', updated_at = now() WHERE id = $1 AND status IN ('PLANNED','IN_PROGRESS') RETURNING id`, [found.row.id]);
  if (!cancelled.length) return res.status(409).json({ error: 'Chuyến đã kết thúc' });
  broadcast({ type: 'trip_changed', id: found.row.id });
  res.json((await loadTrip(dbq, found.row.id))!.trip);
});

tripsApi.patch('/:id', requireAuth('ADMIN'), async (req, res) => {
  const { assigned_to } = z.object({ assigned_to: z.number().int().positive().nullable() }).parse(req.body);
  const found = await loadTrip(dbq, idOf(req.params.id));
  if (!found) return res.status(404).json({ error: 'Không có chuyến này' });
  if (found.row.status === 'COMPLETED' || found.row.status === 'CANCELLED') return res.status(409).json({ error: 'Chuyến đã kết thúc' });
  if (assigned_to && !(await q(`SELECT 1 FROM users WHERE id = $1 AND role IN ('ADMIN', 'COLLECTOR')`, [assigned_to])).length)
    return res.status(400).json({ error: 'Người được giao không hợp lệ' });
  await q(`UPDATE trips SET assigned_to = $2, updated_at = now() WHERE id = $1`, [found.row.id, assigned_to]);
  broadcast({ type: 'trip_changed', id: found.row.id });
  res.json((await loadTrip(dbq, found.row.id))!.trip);
});

// ---------- Từng điểm dừng ----------
// Khoá chuyến, kiểm quyền/trạng thái, chạy `act`, rồi tự hoàn tất chuyến nếu hết điểm chờ. Trả null khi bị từ chối (đã gửi phản hồi).
async function withStop(req: Request, res: Response, act: (c: pg.PoolClient, stop: TripStop & { bin_id: number }) => Promise<Check | void>) {
  const tripId = idOf(req.params.id), stopId = idOf(req.params.stopId);
  const out = await tx(async (c) => {
    const trip = (await c.query<TripRow>(`${TRIP_SQL} WHERE t.id = $1 FOR UPDATE OF t`, [tripId])).rows[0];
    if (!trip || !canViewTrip(trip, user(res))) return { err: { ok: false as const, status: 404, error: 'Không có chuyến này' } };
    const stop = (await c.query<TripStop & { bin_id: number }>(`SELECT * FROM trip_stops WHERE id = $1 AND trip_id = $2`, [stopId, tripId])).rows[0];
    if (!stop) return { err: { ok: false as const, status: 404, error: 'Không có điểm dừng này' } };
    const allowed = canCompleteStop(trip, stop, user(res));
    if (!allowed.ok) return { err: allowed };
    const denied = await act(c, stop);
    if (denied && !denied.ok) return { err: denied };
    const next = nextTripStatus(trip.status, await stopsOf(c, tripId));
    if (next !== trip.status) await c.query(`UPDATE trips SET status = $2, completed_at = now(), updated_at = now() WHERE id = $1`, [tripId, next]);
    else await c.query(`UPDATE trips SET updated_at = now() WHERE id = $1`, [tripId]);
    return { trip: (await loadTrip(c, tripId))!.trip, binId: stop.bin_id };
  });
  if ('err' in out) { fail(res, out.err!); return; }
  broadcast({ type: 'trip_changed', id: tripId });
  return out;
}

tripsApi.post('/:id/stops/:stopId/complete', async (req, res) => {
  z.object({ method: z.enum(['QR', 'MANUAL']) }).parse(req.body);
  const out = await withStop(req, res, async (c, stop) => {
    // Cùng quy tắc với POST /bins/:id/collections: thùng đang có nhiệm vụ sinh viên thì không xác nhận tay
    await c.query('SELECT pg_advisory_xact_lock(40952, 1)');
    const live = await c.query(`SELECT status FROM bins WHERE id = $1 FOR SHARE`, [stop.bin_id]);
    if (live.rows[0]?.status !== 'ACTIVE') return { ok: false, status: 409, error: 'Thùng không còn hoạt động' };
    const busy = await c.query(`SELECT 1 FROM collection_tasks WHERE bin_id = $1 AND status IN ('OFFERED','CLAIMED','REVIEW','COLLECTOR')`, [stop.bin_id]);
    if (busy.rowCount) return { ok: false, status: 409, error: 'Thùng này đang có nhiệm vụ. Xem mục Nhiệm vụ thu gom để xử lý.' };
    // Gộp với tự phát hiện/nút bấm qua saveCollection: một lượt thu duy nhất
    const { event } = await saveCollection(c, { id: stop.bin_id }, 'MANUAL', new Date(), null, null, user(res).id, null, { tripId: Number(req.params.id) });
    await c.query(`UPDATE trip_stops SET status = 'DONE', done_at = now(), done_by = $2, collection_event_id = $3 WHERE id = $1`,
      [stop.id, user(res).id, event.id]);
  });
  if (out) {
    const bin = await getBin(out.binId);
    if (bin?.source === 'SIMULATED') simCollected(bin); // thùng mô phỏng về 0% (chỉ trong tiến trình, không gửi MQTT)
    broadcast({ type: 'changed', bin_id: out.binId });
    res.json(out.trip);
  }
});

for (const [path, status] of [['skip', 'SKIPPED'], ['incident', 'INCIDENT']] as const) {
  tripsApi.post(`/:id/stops/:stopId/${path}`, async (req, res) => {
    const r = validateReason((req.body as { reason?: unknown })?.reason);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const out = await withStop(req, res, async (c, stop) => {
      await c.query(`UPDATE trip_stops SET status = $2, reason = $3, done_at = now(), done_by = $4 WHERE id = $1`, [stop.id, status, r.reason, user(res).id]);
    });
    if (out) res.json(out.trip);
  });
}

// ---------- Tính lại từ vị trí mới ----------
tripsApi.post('/:id/recompute', async (req, res) => {
  const found = await ownTrip(req, res);
  if (!found) return;
  const c = canRecompute(found.row, user(res));
  if (!c.ok) return fail(res, c);
  const from = z.object({ from: point }).parse(req.body).from; // dùng một lần, không lưu
  const pending = remainingStops(found.trip.stops.map((s) => ({ ...s })));
  if (!pending.length) return res.status(409).json({ error: 'Không còn điểm nào cần đi' });

  const summaries = await binSummaries({ includeHidden: true });
  const info = new Map(summaries.map((s) => [s.id, s]));
  const stops = pending.map((s) => ({ ...(info.get(s.bin_id) ?? {}), id: s.bin_id, code: s.bin_code, name: s.bin_name, lat: s.lat, lng: s.lng })) as PlanStop[];
  const located = stops.filter((s) => s.lat !== null && s.lng !== null);
  const missing: Unreachable[] = stops.filter((s) => !located.includes(s)).map((s) => ({
    bin_id: s.id, code: s.code, name: s.name, reason: 'NO_COORDINATES', message: 'Thùng chưa có toạ độ' }));
  if (!located.length) return res.status(400).json({ error: 'Không còn điểm nào có toạ độ', code: 'NO_STOPS', retryable: false });

  let plan: PlanResponse;
  try {
    plan = await planTrip(router(), { start: from, end: found.trip.end, stops: located, mode: found.trip.mode, vehicle: found.trip.vehicle, env: process.env, now: Date.now() });
  } catch (e) { return planError(res, e); }
  plan = { ...plan, unreachable: [...missing, ...plan.unreachable] };

  const out = await tx(async (cl) => {
    const lock = (await cl.query<TripRow>(`${TRIP_SQL} WHERE t.id = $1 FOR UPDATE OF t`, [found.row.id])).rows[0];
    if (!['PLANNED', 'IN_PROGRESS'].includes(lock.status)) return null; // đã kết thúc trong lúc tính
    // Dựng lại từ dữ liệu trong khoá: điểm vừa được xác nhận trong lúc tính vẫn giữ nguyên
    const current = applyRecompute(await stopsOf(cl, lock.id) as (TripStop & { bin_id: number })[], plan.order);
    for (const s of current.filter((x) => x.status === 'PENDING')) await cl.query(`UPDATE trip_stops SET seq = $2 WHERE id = $1`, [s.id, s.seq]);
    await cl.query(`UPDATE trips SET plan = $2, distance_m = $3, duration_s = $4, updated_at = now() WHERE id = $1`,
      [lock.id, JSON.stringify(plan), plan.distance_m, plan.duration_s]);
    return (await loadTrip(cl, lock.id))!.trip;
  });
  if (!out) return res.status(409).json({ error: 'Chuyến đã kết thúc' });
  broadcast({ type: 'trip_changed', id: found.row.id });
  res.json(out);
});
