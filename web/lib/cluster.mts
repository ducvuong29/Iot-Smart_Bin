// Gom điểm theo lưới pixel (không cần thư viện ngoài). Thuần, xác định: cùng đầu vào cho cùng kết quả.
import type { State } from './api-types.mts';

export type ClusterPoint = { id: number; lat: number; lng: number; state: State };
export type Cluster<P extends ClusterPoint = ClusterPoint> = {
  key: string; lat: number; lng: number; count: number; state: State; items: P[];
};

// Từ mức này trở lên không gom nữa, chỉ nhóm các điểm trùng toạ độ
export const CLUSTER_OFF_ZOOM = 18;

// Mức độ nghiêm trọng: lớn hơn = tệ hơn; cụm lấy trạng thái tệ nhất
const SEVERITY: Record<State, number> = { FULL: 4, WARN: 3, OFFLINE: 2, UNKNOWN: 1, NORMAL: 0 };
export const worstState = (a: State, b: State): State => (SEVERITY[b] > SEVERITY[a] ? b : a);

function project(lat: number, lng: number, zoom: number) {
  const scale = 256 * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}

export function clusterPoints<P extends ClusterPoint>(points: P[], zoom: number, cellPx = 50): Cluster<P>[] {
  const cells = new Map<string, P[]>();
  for (const p of [...points].sort((a, b) => a.id - b.id)) {
    let key: string;
    if (zoom >= CLUSTER_OFF_ZOOM) key = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    else {
      const { x, y } = project(p.lat, p.lng, zoom);
      key = `${Math.floor(x / cellPx)}:${Math.floor(y / cellPx)}`;
    }
    const cell = cells.get(key);
    if (cell) cell.push(p); else cells.set(key, [p]);
  }
  return [...cells.entries()].map(([key, items]) => ({
    key,
    lat: items.reduce((s, p) => s + p.lat, 0) / items.length,
    lng: items.reduce((s, p) => s + p.lng, 0) / items.length,
    count: items.length,
    state: items.reduce<State>((s, p) => worstState(s, p.state), 'NORMAL'),
    items,
  }));
}
