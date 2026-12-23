// Khung nhìn bản đồ dùng chung. Chỉ là vùng hiển thị, không phải bộ lọc dữ liệu.
import { campusBoundary } from './campus-boundary.mts';

export type Bounds = [[number, number], [number, number]]; // [[nam, tây], [bắc, đông]]

const campusPoints = campusBoundary.flat();
const lats = campusPoints.map((p) => p[0]);
const lngs = campusPoints.map((p) => p[1]);

// Khuôn viên Bách khoa: mở bản đồ ở đây (tâm ~21,0049; 105,8445, mức thu phóng ~16)
export const HUST_VIEW: { center: [number, number]; zoom: number; bounds: Bounds } = {
  center: [21.0049, 105.8445],
  zoom: 16,
  bounds: [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
};

// "Toàn Hà Nội": các quận nội thành (BinMap nới thêm để chứa mọi thùng/điểm đang vẽ nằm ngoài vùng này)
export const HANOI_VIEW: { center: [number, number]; zoom: number; bounds: Bounds } = {
  center: [21.0285, 105.8542],
  zoom: 13,
  bounds: [[20.985, 105.79], [21.055, 105.885]],
};

// Ranh giới mềm của Hà Nội: ngoài vùng này chỉ cảnh báo, không chặn
export const HANOI_SOFT_BOUNDS = { latMin: 20.55, latMax: 21.4, lngMin: 105.28, lngMax: 106.02 } as const;

export function inHanoiSoftBounds(lat: number, lng: number) {
  const b = HANOI_SOFT_BOUNDS;
  return lat >= b.latMin && lat <= b.latMax && lng >= b.lngMin && lng <= b.lngMax;
}
