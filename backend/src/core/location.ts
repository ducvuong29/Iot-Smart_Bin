// Kiểm tra vị trí thùng: hợp lệ về toạ độ (lỗi cứng) và cảnh báo mềm (xa Hà Nội, gần trùng thùng khác)
import type { LocationWarning } from '../../../web/lib/api-types.mts';

export const NEAR_DUPLICATE_M = 10;
export const HANOI_SOFT_BOUNDS = { latMin: 20.55, latMax: 21.4, lngMin: 105.28, lngMax: 106.02 };

type P = { lat: number; lng: number };

export function validateCoords(lat: unknown, lng: unknown): { ok: true } | { ok: false; message: string } {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, message: 'Toạ độ phải là số' };
  }
  if (lat < -90 || lat > 90) return { ok: false, message: 'Vĩ độ phải nằm trong khoảng -90 đến 90' };
  if (lng < -180 || lng > 180) return { ok: false, message: 'Kinh độ phải nằm trong khoảng -180 đến 180' };
  if (lat === 0 && lng === 0) return { ok: false, message: 'Toạ độ (0, 0) không phải vị trí thật' };
  return { ok: true };
}

export function haversineM(a: P, b: P): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function inHanoiSoftBounds(lat: number, lng: number): boolean {
  const b = HANOI_SOFT_BOUNDS;
  return lat >= b.latMin && lat <= b.latMax && lng >= b.lngMin && lng <= b.lngMax;
}

// others: các thùng khác (đã loại thùng đang sửa) còn hoạt động hoặc ẩn, không tính thùng đã xoá
export function checkLocation(
  lat: number, lng: number, others: { id: number; lat: number | null; lng: number | null }[],
): LocationWarning[] {
  const warnings: LocationWarning[] = [];
  if (!inHanoiSoftBounds(lat, lng)) {
    warnings.push({ code: 'FAR_FROM_HANOI', message: 'Vị trí này nằm xa Hà Nội. Hãy kiểm tra lại trước khi lưu.' });
  }
  let nearest: { id: number; d: number } | null = null;
  for (const o of others) {
    if (o.lat === null || o.lng === null) continue;
    const d = haversineM({ lat, lng }, { lat: o.lat, lng: o.lng });
    if (d <= NEAR_DUPLICATE_M && (!nearest || d < nearest.d)) nearest = { id: o.id, d };
  }
  if (nearest) {
    warnings.push({
      code: 'NEAR_DUPLICATE', other_bin_id: nearest.id,
      message: `Đã có thùng khác cách vị trí này khoảng ${Math.round(nearest.d)} m. Có thể bạn đang nhập trùng thùng.`,
    });
  }
  return warnings;
}
