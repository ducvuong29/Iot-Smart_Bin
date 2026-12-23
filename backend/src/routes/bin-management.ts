// Quản lý thùng: PATCH /bins/:id/management, ảnh thùng. File này KHÔNG được dùng MQTT (test T03 kiểm tra mã nguồn).
// Cấu hình thiết bị (PUT /bins/:id/config) nằm ở bin-config.ts và được gắn vào router này ở cuối.
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { q } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { binSummaries } from '../state.ts';
import { broadcast } from '../ws.ts';
import { parseJpegBase64 } from '../core/bin-photo.ts';
import { makeBinService } from '../core/bin-service.ts';
import { binRepo, sendHttpError } from './bin-repo.ts';
import { binConfigApi } from './bin-config.ts';

export const binManagementApi = express.Router();

const idOf = (req: Request) => z.coerce.number().int().positive().parse(req.params.id);

// Cổng chặn: đường quản lý không có đường nào ra thiết bị
const noDevice = {
  publishConfig() { throw new Error('Đường quản lý không được đẩy cấu hình'); },
  clearConfig() { throw new Error('Đường quản lý không được gỡ cấu hình'); },
  sendCommand(): boolean { throw new Error('Đường quản lý không được gửi lệnh'); },
};
const service = makeBinService({ repo: binRepo, gateway: noDevice });

binManagementApi.patch('/:id/management', requireAuth('ADMIN'), async (req, res) => {
  try {
    const id = idOf(req);
    const bin = await service.updateManagement(id, req.body, res.locals.user);
    broadcast({ type: 'changed', bin_id: bin.id });
    res.json((await binSummaries({ id, includeHidden: true }))[0]);
  } catch (e) { sendHttpError(res, e); }
});

// ---- ảnh thùng ----
const photoBody = express.json({ limit: '4mb' });
binManagementApi.put('/:id/photo', requireAuth('ADMIN'), photoBody, async (req, res) => {
  const id = idOf(req);
  const body = z.object({ photo: z.string().max(2_100_000) }).safeParse(req.body);
  const bytes = body.success ? parseJpegBase64(body.data.photo) : null;
  if (!bytes) return res.status(400).json({ error: 'Cần ảnh JPEG, tối đa 1,5 MB' });
  if (!(await binRepo.get(id))) return res.status(404).json({ error: 'Không có thùng này' });
  await q(`INSERT INTO bin_photos (bin_id, data, updated_by, updated_at) VALUES ($1, $2, $3, now())
    ON CONFLICT (bin_id) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = now()`,
  [id, bytes, res.locals.user.id]);
  broadcast({ type: 'changed', bin_id: id });
  res.status(204).end();
});
binManagementApi.delete('/:id/photo', requireAuth('ADMIN'), async (req, res) => {
  const id = idOf(req);
  await q('DELETE FROM bin_photos WHERE bin_id = $1', [id]);
  broadcast({ type: 'changed', bin_id: id });
  res.status(204).end();
});

binManagementApi.get('/:id/photo', async (req, res) => {
  const [photo] = await q<{ mime: string; data: Buffer }>(
    `SELECT p.mime, p.data FROM bin_photos p JOIN bins b ON b.id = p.bin_id WHERE p.bin_id = $1 AND b.status <> 'DELETED'`, [idOf(req)]);
  if (!photo) return res.status(404).json({ error: 'Thùng chưa có ảnh' });
  res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=60' }).send(photo.data);
});

binManagementApi.use(binConfigApi);
