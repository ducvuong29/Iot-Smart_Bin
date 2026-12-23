// Điểm tập kết của chuyến đi (khác điểm giao rác của nhiệm vụ sinh viên). Xoá = ngừng dùng (active=false).
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { q } from '../db.ts';
import { requireAuth, type AuthUser } from '../auth.ts';

export const depotsApi = express.Router();
const id = (req: Request) => z.coerce.number().int().positive().parse(req.params.id);

const depotBody = z.object({
  name: z.string().trim().min(1, 'Cần nhập tên điểm tập kết').max(100),
  address: z.string().trim().max(200).nullable().optional(),
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
});
const COLS = 'id, name, address, lat, lng, active';

depotsApi.get('/', async (req: Request, res: Response) => {
  const all = req.query.all === '1' && (res.locals.user as AuthUser).role === 'ADMIN';
  res.json(await q(`SELECT ${COLS} FROM depots ${all ? '' : 'WHERE active'} ORDER BY name, id`));
});

depotsApi.post('/', requireAuth('ADMIN'), async (req, res) => {
  const b = depotBody.parse(req.body);
  const [row] = await q(`INSERT INTO depots (name, address, lat, lng) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
    [b.name, b.address || null, b.lat, b.lng]);
  res.status(201).json(row);
});

depotsApi.put('/:id', requireAuth('ADMIN'), async (req, res) => {
  const b = depotBody.extend({ active: z.boolean().optional() }).parse(req.body);
  const [row] = await q(`UPDATE depots SET name = $2, address = $3, lat = $4, lng = $5, active = COALESCE($6, active)
    WHERE id = $1 RETURNING ${COLS}`, [id(req), b.name, b.address || null, b.lat, b.lng, b.active ?? null]);
  if (!row) return res.status(404).json({ error: 'Không có điểm tập kết này' });
  res.json(row);
});

depotsApi.delete('/:id', requireAuth('ADMIN'), async (req, res) => {
  const [row] = await q(`UPDATE depots SET active = false WHERE id = $1 RETURNING ${COLS}`, [id(req)]);
  if (!row) return res.status(404).json({ error: 'Không có điểm tập kết này' });
  res.json(row);
});
