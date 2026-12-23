// Truy cập CSDL cho cập nhật thùng (không dùng MQTT)
import type { Response } from 'express';
import { q } from '../db.ts';
import type { Bin } from '../state.ts';
import { type BinRepo, HttpError } from '../core/bin-service.ts';

export const binRepo: BinRepo = {
  async get(id) {
    return (await q<Bin>("SELECT * FROM bins WHERE id = $1 AND status <> 'DELETED'", [id]))[0];
  },
  others: (excludeId) => q<{ id: number; lat: number | null; lng: number | null }>(
    "SELECT id, lat, lng FROM bins WHERE id <> $1 AND status <> 'DELETED' AND lat IS NOT NULL", [excludeId]),
  async findOrCreateArea(name) {
    const [found] = await q<{ id: number }>('SELECT id FROM areas WHERE lower(name) = lower($1) ORDER BY id LIMIT 1', [name]);
    return found?.id ?? (await q<{ id: number }>('INSERT INTO areas (name) VALUES ($1) RETURNING id', [name]))[0].id;
  },
  async update(id, patch) {
    const keys = Object.keys(patch);
    return (await q<Bin>(
      `UPDATE bins SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 AND status <> 'DELETED' RETURNING *`,
      [id, ...keys.map((k) => patch[k])]))[0];
  },
};

export function sendHttpError(res: Response, e: unknown) {
  if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
  throw e;
}

