// Tra cứu thùng theo mã QR (A, C, S): chỉ đọc hồ sơ công khai, không cấp quyền xác nhận thu gom
import express from 'express';
import type { AuthUser } from '../auth.ts';
import { q } from '../db.ts';
import { binSummaries, getBinByCode } from '../state.ts';
import { resolveLookup } from '../core/incident-flow.ts';
import type { LookupBin } from '../core/types.ts';

export const lookupApi = express.Router();

lookupApi.get('/bins/by-code/:code', async (req, res) => {
  const user = res.locals.user as AuthUser;
  const found = await resolveLookup(String(req.params.code), user.role, {
    async findByCode(code) {
      const bin = await getBinByCode(code);
      return bin ? (await binSummaries({ includeHidden: true, id: bin.id }))[0] : undefined;
    },
  });
  if (found.status !== 200) return res.status(found.status).json({ error: found.error });
  const b = found.bin;
  const out: LookupBin = {
    id: b.id, code: b.code, name: b.name, address: b.address, location_note: b.location_note, lat: b.lat, lng: b.lng,
    area_name: b.area_name, state: b.state, fill_pct: b.fill_pct, has_photo: b.has_photo,
  };
  res.set('Cache-Control', 'no-store').json(out);
});

// Ảnh thùng cho mã QR: cùng quy tắc hiển thị với tra cứu (sinh viên không thấy thùng ẩn), nên sinh viên đọc được
lookupApi.get('/bins/by-code/:code/photo', async (req, res) => {
  const user = res.locals.user as AuthUser;
  const found = await resolveLookup(String(req.params.code), user.role, {
    findByCode: async (code) => (await getBinByCode(code)) ?? undefined,
  });
  if (found.status !== 200) return res.status(found.status).json({ error: found.error });
  const [photo] = await q<{ mime: string; data: Buffer }>(
    `SELECT p.mime, p.data FROM bin_photos p JOIN bins b ON b.id = p.bin_id WHERE p.bin_id = $1 AND b.status <> 'DELETED'`, [found.bin.id]);
  if (!photo) return res.status(404).json({ error: 'Thùng chưa có ảnh' });
  res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=60' }).send(photo.data);
});
