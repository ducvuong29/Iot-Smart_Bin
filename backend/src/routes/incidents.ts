// Phản ánh sự cố (CAP-8): tách khỏi cảnh báo cảm biến. Phân quyền trong từng đường; không gọi MQTT.
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.ts';
import { type AuthUser, requireAuth } from '../auth.ts';
import { proofPhoto } from '../collection-tasks.ts';
import { broadcast } from '../ws.ts';
import {
  canViewIncident, canViewIncidentPhoto, INCIDENT_CHAIN, INCIDENT_TYPES, nextAssignee, studentCanSee, transitionDenial,
} from '../core/incident-flow.ts';
import type { Incident, IncidentStatus } from '../../../web/lib/api-types.mts';

export const incidentsApi = express.Router();
const user = (res: Response) => res.locals.user as AuthUser;
const idParam = (req: Request) => z.coerce.number().int().positive().parse(req.params.id);
const changed = (id: number) => broadcast({ type: 'incident_changed', id });

const createBody = z.object({
  bin_id: z.number().int().positive(), type: z.enum(INCIDENT_TYPES),
  description: z.string().trim().max(1000).default(''), photo: z.string().max(2_100_000).optional(),
});
const statusBody = z.object({
  to: z.enum(INCIDENT_CHAIN), note: z.string().trim().max(300).optional(), assignee_id: z.number().int().positive().nullable().optional(),
});
const listQuery = z.object({
  status: z.enum(INCIDENT_CHAIN).optional(), bin: z.coerce.number().int().positive().optional(), mine: z.literal('1').optional(),
});

const SELECT = `SELECT r.id, r.bin_id, b.code AS bin_code, b.name AS bin_name, r.type, r.description, r.status, r.reporter_id,
    ru.name AS reporter_name, r.assignee_id, au.name AS assignee_name, r.photo IS NOT NULL AS has_photo, r.created_at, r.updated_at
  FROM incident_reports r JOIN bins b ON b.id = r.bin_id JOIN users ru ON ru.id = r.reporter_id
  LEFT JOIN users au ON au.id = r.assignee_id`;

async function withHistory(rows: any[]): Promise<Incident[]> {
  if (!rows.length) return [];
  const hist = await q(`SELECT h.report_id, h.from_status, h.to_status, u.name AS actor_name, h.note, h.at
    FROM incident_history h JOIN users u ON u.id = h.actor_id WHERE h.report_id = ANY($1::int[]) ORDER BY h.at, h.id`,
  [rows.map((r) => r.id)]);
  return rows.map((r) => ({
    ...r, history: hist.filter((h) => h.report_id === r.id).map(({ report_id: _r, ...h }) => h),
  }));
}

incidentsApi.post('/', express.json({ limit: '4mb' }), async (req, res) => {
  const u = user(res);
  const body = createBody.parse(req.body);
  const photo = body.photo === undefined ? null : proofPhoto(body.photo);
  if (body.photo !== undefined && !photo) return res.status(400).json({ error: 'Ảnh phải là JPEG, tối đa 1,5 MB' });
  const [bin] = await q<{ id: number; status: string }>("SELECT id, status FROM bins WHERE id = $1 AND status <> 'DELETED'", [body.bin_id]);
  // Sinh viên chỉ báo cho thùng đang hoạt động; thùng ẩn/đã xoá trả 404 như không tồn tại
  if (!bin || (u.role === 'STUDENT' && !studentCanSee(bin))) return res.status(404).json({ error: 'Không tìm thấy thùng' });
  const id = await tx(async (c) => {
    const [row] = (await c.query('INSERT INTO incident_reports (bin_id, reporter_id, type, description, photo) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [bin.id, u.id, body.type, body.description, photo])).rows;
    await c.query("INSERT INTO incident_history (report_id, from_status, to_status, actor_id) VALUES ($1, NULL, 'NEW', $2)", [row.id, u.id]);
    return row.id as number;
  });
  changed(id);
  const [created] = await withHistory(await q(`${SELECT} WHERE r.id = $1`, [id]));
  res.status(201).json(created);
});

incidentsApi.get('/', async (req, res) => {
  const u = user(res);
  const f = listQuery.parse(req.query);
  const rows = await q(`${SELECT} WHERE ($1::text IS NULL OR r.status = $1) AND ($2::int IS NULL OR r.bin_id = $2)
      AND ($3::int IS NULL OR r.reporter_id = $3) ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
  [f.status ?? null, f.bin ?? null, u.role === 'STUDENT' || f.mine ? u.id : null]);
  res.json(await withHistory(rows));
});

incidentsApi.get('/:id/photo', async (req, res) => {
  const [row] = await q<{ photo: Buffer | null; reporter_id: number }>('SELECT photo, reporter_id FROM incident_reports WHERE id = $1', [idParam(req)]);
  // 404 chung cho "không có" và "không được xem" để không lộ sự tồn tại
  if (!row?.photo || !canViewIncidentPhoto(user(res), row.reporter_id)) return res.status(404).json({ error: 'Không có ảnh' });
  res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'image/jpeg' }).send(row.photo);
});

incidentsApi.get('/:id', async (req, res) => {
  const [row] = await q(`${SELECT} WHERE r.id = $1`, [idParam(req)]);
  if (!row || !canViewIncident(user(res), row.reporter_id)) return res.status(404).json({ error: 'Không tìm thấy phản ánh' });
  res.json((await withHistory([row]))[0]);
});

incidentsApi.post('/:id/status', requireAuth('ADMIN', 'COLLECTOR'), async (req, res) => {
  const u = user(res);
  const id = idParam(req);
  const body = statusBody.parse(req.body);
  if (body.assignee_id) {
    const [target] = await q("SELECT id FROM users WHERE id = $1 AND role IN ('ADMIN','COLLECTOR')", [body.assignee_id]);
    if (!target) return res.status(400).json({ error: 'Người phụ trách phải là quản trị viên hoặc nhân viên thu gom' });
  }
  const result = await tx(async (c) => {
    const [cur] = (await c.query('SELECT status, assignee_id FROM incident_reports WHERE id = $1 FOR UPDATE', [id])).rows as
      { status: IncidentStatus; assignee_id: number | null }[];
    if (!cur) return { code: 404, error: 'Không tìm thấy phản ánh' };
    const denial = transitionDenial(cur.status, body.to, u, cur.assignee_id);
    if (denial === 'ILLEGAL') return { code: 409, error: 'Không thể chuyển sang trạng thái này (chỉ đi lần lượt Mới → Đã tiếp nhận → Đang xử lý → Hoàn thành)' };
    if (denial === 'FORBIDDEN') return { code: 403, error: 'Chỉ người phụ trách hoặc quản trị viên được chuyển bước này' };
    const assignee = nextAssignee(body.to, u, cur.assignee_id, body.assignee_id);
    if (assignee === null) return { code: 403, error: 'Chỉ quản trị viên được giao cho người khác; khi tiếp nhận phải có người phụ trách' };
    await c.query('UPDATE incident_reports SET status = $2, assignee_id = $3, updated_at = now() WHERE id = $1', [id, body.to, assignee]);
    await c.query('INSERT INTO incident_history (report_id, from_status, to_status, actor_id, note) VALUES ($1,$2,$3,$4,$5)',
      [id, cur.status, body.to, u.id, body.note || null]);
    return { code: 200 };
  });
  if (result.code !== 200) return res.status(result.code).json({ error: result.error });
  changed(id);
  res.json((await withHistory(await q(`${SELECT} WHERE r.id = $1`, [id])))[0]);
});
