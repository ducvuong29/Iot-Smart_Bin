// Đường dành cho sinh viên (S, A, C): thùng còn chỗ gần nhất
import express from 'express';
import { z } from 'zod';
import { binSummaries } from '../state.ts';
import { nearestAvailable } from '../core/incident-flow.ts';

export const studentApi = express.Router();

const nearestQuery = z.object({
  lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

studentApi.get('/nearest-bins', async (req, res) => {
  const { lat, lng, limit } = nearestQuery.parse(req.query);
  const bins = await binSummaries(); // chỉ thùng ACTIVE, cả thật và mô phỏng
  res.json(nearestAvailable(bins, { lat, lng }, limit).map((b) => ({
    id: b.id, code: b.code, name: b.name, address: b.address, location_note: b.location_note, lat: b.lat, lng: b.lng,
    area_name: b.area_name, source: b.source, state: b.state, fill_pct: b.fill_pct, has_photo: b.has_photo, distance_m: b.distance_m,
  })));
});
