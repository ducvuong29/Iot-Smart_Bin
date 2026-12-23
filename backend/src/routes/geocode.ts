// Tìm địa chỉ (proxy Nominatim): luôn 200, available=false khi tắt hoặc lỗi
import express from 'express';
import { z } from 'zod';
import { createGeocoder } from '../core/geocode.ts';
import { createLimiter } from '../core/rate-limiter.ts';

export const geocodeApi = express.Router();

// Đọc env mỗi lần để bật/tắt không cần khởi tạo lại; bộ giới hạn và cache dùng chung cả tiến trình
const limiter = createLimiter(Math.max(1000, Number(process.env.GEOCODER_MIN_INTERVAL_MS) || 1100));
let geocoder: ReturnType<typeof createGeocoder> | null = null;
let key = '';
function get() {
  const env = { GEOCODER_URL: process.env.GEOCODER_URL, GEOCODER_USER_AGENT: process.env.GEOCODER_USER_AGENT };
  const k = JSON.stringify(env);
  if (!geocoder || k !== key) { geocoder = createGeocoder(env, fetch as never, limiter); key = k; }
  return geocoder;
}

const searchQuery = z.object({ q: z.string().trim().min(3, 'Nhập ít nhất 3 ký tự').max(200) });
const reverseQuery = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) });

geocodeApi.get('/search', async (req, res) => {
  res.json(await get().search(searchQuery.parse(req.query).q));
});
geocodeApi.get('/reverse', async (req, res) => {
  const { lat, lng } = reverseQuery.parse(req.query);
  res.json(await get().reverse(lat, lng));
});
