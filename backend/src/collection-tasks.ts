import express from 'express';
import { z } from 'zod';
import { type AuthUser, requireAuth } from './auth.ts';
import { isOnCampus } from '../../web/lib/campus-boundary.mts';
import { q, tx } from './db.ts';
import { sendCommand } from './mqtt.ts';
import { simCollected, simFilled } from './sim.ts';
import { type Bin, evaluateAlerts, lastSeen, saveCollection } from './state.ts';
import { broadcast } from './ws.ts';

export const taskApi = express.Router();
const taskId = (value: unknown) => z.coerce.number().int().positive().parse(value);
const changed = () => broadcast({ type: 'collection_tasks_changed' });

export async function syncCollectionTasks() {
  const updated = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(40952, 1)');
    const bins = (await c.query<Pick<Bin, 'id' | 'lat' | 'lng'> & { needs_collection: boolean; offer: boolean }>(`
      SELECT b.id, b.lat, b.lng,
        COALESCE(t.fill_pct >= b.warn_pct AND (k.collected_at IS NULL OR k.collected_at < t.measured_at), false) AS needs_collection,
        COALESCE(t.fill_pct >= b.full_pct AND (k.collected_at IS NULL OR k.collected_at < t.measured_at), false) AS offer
      FROM bins b
      LEFT JOIN LATERAL (
        SELECT fill_pct, measured_at FROM telemetry WHERE bin_id = b.id AND quality = 'OK' AND NOT lid_open
          AND fill_pct IS NOT NULL ORDER BY measured_at DESC, id DESC LIMIT 1
      ) t ON true
      LEFT JOIN LATERAL (
        SELECT collected_at FROM collection_events WHERE bin_id = b.id ORDER BY collected_at DESC LIMIT 1
      ) k ON true
      WHERE b.status = 'ACTIVE' AND b.lat IS NOT NULL AND b.lng IS NOT NULL`)).rows.filter((b) => isOnCampus(b.lat, b.lng));
    const cancelled = await c.query(`
      UPDATE collection_tasks SET status = 'CANCELLED'
      WHERE (status IN ('OFFERED','COLLECTOR') AND NOT (bin_id = ANY($1::int[])))
         OR (status = 'CLAIMED' AND NOT (bin_id = ANY($2::int[])))`,
    [bins.filter((b) => b.needs_collection).map((b) => b.id), bins.map((b) => b.id)]);
    const expired = await c.query(`UPDATE collection_tasks SET status = 'COLLECTOR'
      WHERE status = 'OFFERED' AND offer_until <= clock_timestamp()`);
    const opened = await c.query(`
      INSERT INTO collection_tasks (bin_id, status) SELECT unnest($1::int[]), 'OFFERED'
      ON CONFLICT (bin_id) WHERE status IN ('OFFERED','CLAIMED','REVIEW','COLLECTOR') DO NOTHING`,
    [bins.filter((b) => b.offer).map((b) => b.id)]);
    return cancelled.rowCount || expired.rowCount || opened.rowCount;
  });
  if (updated) changed();
}

taskApi.get('/', async (_req, res) => {
  const { role, id } = res.locals.user as AuthUser;
  const tasks = await q(`
    SELECT t.id, t.bin_id, t.status, t.offer_until, t.submitted_at, t.review_note, t.drop_point,
           b.name AS bin_name, b.code AS bin_code, b.source,
           CASE WHEN $1 <> 'STUDENT' OR t.student_id = $2 THEN b.lat END AS lat,
           CASE WHEN $1 <> 'STUDENT' OR t.student_id = $2 THEN b.lng END AS lng,
           u.name AS student_name
    FROM collection_tasks t JOIN bins b ON b.id = t.bin_id LEFT JOIN users u ON u.id = t.student_id
    WHERE ($1 = 'STUDENT' AND ((t.status = 'OFFERED' AND t.offer_until > clock_timestamp() AND b.status = 'ACTIVE')
      OR t.student_id = $2))
       OR ($1 = 'COLLECTOR' AND t.status = 'COLLECTOR' AND b.status = 'ACTIVE')
       OR ($1 = 'ADMIN' AND (t.status IN ('OFFERED','CLAIMED','REVIEW') OR (t.status = 'COLLECTOR' AND b.status = 'ACTIVE')))
    ORDER BY (t.status = 'REVIEW') DESC, (t.status IN ('OFFERED','CLAIMED','COLLECTOR')) DESC, t.id DESC LIMIT 100`, [role, id]);
  const points = await q('SELECT id, name, lat, lng FROM collection_drop_point ORDER BY id');
  const approved = role === 'STUDENT'
    ? (await q<{ count: number }>(`SELECT count(*)::int AS count FROM collection_tasks WHERE student_id = $1 AND status = 'APPROVED'`, [id]))[0].count
    : 0;
  res.json({ tasks, approved, dropPoint: role === 'ADMIN' ? points[0] ?? null : null, dropPoints: role === 'ADMIN' ? points : [], canClaim: points.length > 0 });
});

taskApi.put('/drop-point', requireAuth('ADMIN'), async (req, res) => {
  const point = z.object({ name: z.string().trim().min(1).max(120), lat: z.number(), lng: z.number() })
    .refine(({ lat, lng }) => isOnCampus(lat, lng), 'Điểm đổ rác phải nằm trong khuôn viên HUST').parse(req.body);
  await q(`INSERT INTO collection_drop_point (id, name, lat, lng) VALUES (1, $1, $2, $3)
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, lat = excluded.lat, lng = excluded.lng`,
  [point.name, point.lat, point.lng]);
  changed();
  res.status(204).end();
});

taskApi.post('/:id/claim', requireAuth('STUDENT'), async (req, res) => {
  const [task] = await q(`
    UPDATE collection_tasks t SET status = 'CLAIMED', student_id = $2,
      drop_point = jsonb_build_object('name', d.name, 'lat', d.lat, 'lng', d.lng)
    FROM bins b CROSS JOIN LATERAL (
      SELECT name, lat, lng FROM collection_drop_point
      ORDER BY power(lat - b.lat, 2) + power((lng - b.lng) * cos(radians(b.lat)), 2), id LIMIT 1
    ) d
    WHERE t.id = $1 AND t.bin_id = b.id AND b.status = 'ACTIVE'
      AND t.status = 'OFFERED' AND t.offer_until > clock_timestamp() RETURNING t.id`,
  [taskId(req.params.id), res.locals.user.id]);
  if (!task) return res.status(409).json({ error: 'Nhiệm vụ đã hết hạn, đã có người nhận hoặc chưa có điểm đổ rác' });
  changed();
  res.status(204).end();
});

taskApi.post('/:id/release', requireAuth('STUDENT'), async (req, res) => {
  const [task] = await q(`UPDATE collection_tasks SET status = 'COLLECTOR',
    student_id = NULL, drop_point = NULL, review_note = NULL
    WHERE id = $1 AND student_id = $2 AND status = 'CLAIMED' RETURNING id`, [taskId(req.params.id), res.locals.user.id]);
  if (!task) return res.status(409).json({ error: 'Nhiệm vụ không còn được giao cho bạn' });
  changed();
  res.status(204).end();
});

export const MAX_PHOTO_BYTES = 1_500_000;
export function proofPhoto(value: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length <= MAX_PHOTO_BYTES && bytes.length > 4 &&
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217 ? bytes : null;
}

const proofPath = '/:id/proof';
taskApi.post(proofPath, requireAuth('STUDENT'), express.json({ limit: '4mb' }), async (req, res) => {
  const payload = z.object({
    clean: z.string().max(2_000_000), disposal: z.string().max(2_000_000),
  }).parse(req.body);
  const clean = proofPhoto(payload.clean);
  const disposal = proofPhoto(payload.disposal);
  if (!clean || !disposal || clean.equals(disposal)) {
    return res.status(400).json({ error: 'Cần hai ảnh JPEG khác nhau, mỗi ảnh tối đa 1,5 MB' });
  }
  const [task] = await q(`UPDATE collection_tasks SET status = 'REVIEW', submitted_at = now(),
      clean_photo = $3, disposal_photo = $4, review_note = NULL
    WHERE id = $1 AND student_id = $2 AND status = 'CLAIMED' RETURNING id`,
  [taskId(req.params.id), res.locals.user.id, clean, disposal]);
  if (!task) return res.status(409).json({ error: 'Nhiệm vụ đã gửi minh chứng hoặc không được giao cho bạn' });
  changed();
  res.status(204).end();
});

taskApi.get(proofPath, requireAuth('ADMIN'), async (req, res) => {
  const [task] = await q<{ clean_photo: Buffer; disposal_photo: Buffer }>(
    `SELECT clean_photo, disposal_photo FROM collection_tasks WHERE id = $1 AND status = 'REVIEW'`, [taskId(req.params.id)]);
  if (!task) return res.status(404).json({ error: 'Không có minh chứng đang chờ duyệt' });
  res.set('Cache-Control', 'no-store').json({ clean: task.clean_photo.toString('base64'), disposal: task.disposal_photo.toString('base64') });
});

taskApi.post('/:id/reject', requireAuth('ADMIN'), async (req, res) => {
  const { note } = z.object({ note: z.string().trim().min(1).max(400) }).parse(req.body);
  const [task] = await q(`UPDATE collection_tasks SET status = 'CLAIMED', review_note = $2,
    submitted_at = NULL, clean_photo = NULL, disposal_photo = NULL WHERE id = $1 AND status = 'REVIEW' RETURNING id`,
  [taskId(req.params.id), note]);
  if (!task) return res.status(409).json({ error: 'Minh chứng không còn chờ duyệt' });
  changed();
  res.status(204).end();
});

taskApi.post('/:id/finish', requireAuth('ADMIN', 'COLLECTOR'), async (req, res) => {
  const { id: userId, role } = res.locals.user as AuthUser;
  const id = taskId(req.params.id);
  const bin = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(40952, 1)');
    const [task] = (await c.query<{ bin_id: number; student_id: number | null; submitted_at: Date | null; offered_at: Date; status: string }>(
      `SELECT bin_id, student_id, submitted_at, offered_at, status FROM collection_tasks WHERE id = $1 FOR UPDATE`, [id])).rows;
    if (!task || (task.status !== 'COLLECTOR' && !(task.status === 'REVIEW' && role === 'ADMIN'))) return null;
    const [bin] = (await c.query<Bin>('SELECT * FROM bins WHERE id = $1 FOR SHARE', [task.bin_id])).rows;
    if (task.status === 'COLLECTOR' && bin.status !== 'ACTIVE') return null;
    const approved = task.status === 'REVIEW';
    await saveCollection(c, bin, 'MANUAL', bin.source === 'SIMULATED' ? new Date() : task.submitted_at ?? new Date(), null, null, task.student_id ?? userId, task.offered_at, { taskId: id });
    await c.query('UPDATE collection_tasks SET status = $2 WHERE id = $1', [id, approved ? 'APPROVED' : 'COLLECTED']);
    return bin;
  });
  if (!bin) return res.status(409).json({ error: 'Nhiệm vụ không còn ở trạng thái có thể hoàn tất' });
  if (bin.source === 'SIMULATED') { simCollected(bin); sendCommand(bin, { cmd: 'collected' }); }
  changed();
  res.status(204).end();
});

// Tạo mẫu đo đầy cho thùng demo trên máy chưa kết nối MQTT.
taskApi.post('/demo/:id', requireAuth('ADMIN'), async (req, res) => {
  const [bin] = await q<Bin>(`SELECT * FROM bins WHERE id = $1 AND source = 'SIMULATED' AND status = 'ACTIVE'`,
    [taskId(req.params.id)]);
  if (!bin || !isOnCampus(bin.lat, bin.lng)) {
    return res.status(409).json({ error: 'Chỉ mô phỏng thùng đang hoạt động trong khuôn viên HUST' });
  }
  await q(`INSERT INTO telemetry (bin_id, boot_id, seq, measured_at, distance_cm, fill_pct, quality)
    VALUES ($1, -2, nextval(pg_get_serial_sequence('telemetry', 'id')), clock_timestamp(), $2, 100, 'OK')`,
  [bin.id, bin.full_dist_cm]);
  simFilled(bin.id);
  lastSeen.set(bin.id, Date.now());
  await evaluateAlerts(bin);
  await syncCollectionTasks();
  changed();
  res.status(204).end();
});
