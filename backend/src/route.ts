// Tìm thứ tự đi qua mọi thùng tối ưu giữa điểm đầu và điểm cuối cố định (bài toán người bán hàng, đường mở).
// Tối ưu tổng quãng đường. OSRM cho bảng quãng đường theo đường thật và hình dạng tuyến; thứ tự do bestOrder tự tính,
// vì hàm trip của OSRM chỉ tối ưu thời gian và chỉ xấp xỉ khi có nhiều điểm.

import type { Router } from './core/route-plan.ts';
import type { LatLng, Vehicle } from './core/types.ts';

export const MAX_STOPS = 98; // máy chủ OSRM nhận tối đa 100 tọa độ, trừ điểm đầu và cuối
export const EXACT_STOPS = 15;      // quy hoạch động: 2^15 × 15 × 15 ≈ 7 triệu phép tính
export const SEARCH_MS = 400; // shortcut: chặn vòng lặp sự kiện 0,4 s mỗi lần tìm, chuyển sang worker nếu nhiều người dùng cùng lúc

// M[i][j]: chi phí đi từ i tới j (không đối xứng vì đường một chiều). Điểm 0 là đầu, điểm cuối cùng là đích.
// Trả về thứ tự các điểm ở giữa; exact = chắc chắn tối ưu.
export function bestOrder(M: number[][], exactStops = EXACT_STOPS, searchMs = SEARCH_MS): { order: number[]; exact: boolean } {
  const stops = M.length - 2;
  if (stops <= 1) return { order: stops === 1 ? [1] : [], exact: true };
  return stops <= exactStops ? { order: heldKarp(M), exact: true } : { order: localSearch(M, searchMs), exact: false };
}

// Quy hoạch động Held–Karp: best[tập đã thăm][điểm đang đứng]
function heldKarp(M: number[][]): number[] {
  const m = M.length - 2, end = M.length - 1, full = (1 << m) - 1;
  const best = new Float64Array((full + 1) * m).fill(Infinity);
  const from = new Int8Array((full + 1) * m).fill(-1);
  for (let i = 0; i < m; i++) best[(1 << i) * m + i] = M[0][i + 1];
  for (let set = 1; set <= full; set++) {
    for (let i = 0; i < m; i++) {
      const cost = best[set * m + i];
      if (cost === Infinity) continue;
      for (let j = 0; j < m; j++) {
        if (set & (1 << j)) continue;
        const next = (set | (1 << j)) * m + j;
        if (cost + M[i + 1][j + 1] < best[next]) { best[next] = cost + M[i + 1][j + 1]; from[next] = i; }
      }
    }
  }
  let last = 0;
  for (let i = 1; i < m; i++) if (best[full * m + i] + M[i + 1][end] < best[full * m + last] + M[last + 1][end]) last = i;
  const order: number[] = [];
  for (let set = full, i = last; i >= 0;) {
    order.unshift(i + 1);
    const prev = from[set * m + i];
    set ^= 1 << i;
    i = prev;
  }
  return order;
}

const cost = (M: number[][], p: number[]) => p.reduce((sum, x, i) => (i ? sum + M[p[i - 1]][x] : 0), 0);

// Tìm kiếm cục bộ lặp: bắt đầu từ "điểm gần nhất", cải thiện hết mức, rồi xáo trộn nhẹ và cải thiện lại cho tới hết giờ
function localSearch(M: number[][], searchMs: number): number[] {
  const n = M.length, deadline = Date.now() + searchMs;
  const start = [0];
  const left = new Set(Array.from({ length: n - 2 }, (_, i) => i + 1));
  while (left.size) {
    const here = start.at(-1)!;
    const next = [...left].reduce((a, b) => (M[here][b] < M[here][a] ? b : a));
    start.push(next);
    left.delete(next);
  }
  let best = improve(M, [...start, n - 1], deadline), bestCost = cost(M, best), current = best;
  while (Date.now() < deadline) {
    // Đổi chỗ hai cặp đoạn ở vị trí ngẫu nhiên: bước nhảy mà improve() khó tự hoàn lại
    let kicked = current;
    for (let t = 0; t < 2; t++) {
      const [a, b, c] = Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * (n - 1))).sort((x, y) => x - y);
      kicked = [...kicked.slice(0, a), ...kicked.slice(b, c), ...kicked.slice(a, b), ...kicked.slice(c)];
    }
    const p = improve(M, kicked, deadline), pCost = cost(M, p);
    if (pCost < bestCost) { best = p; bestCost = pCost; }
    if (pCost < bestCost * 1.05) current = p; // chấp nhận kém tới 5% để không kẹt quanh một lời giải
  }
  return best.slice(1, -1);
}

// Lặp lại phép đổi tốt nhất: lấy một đoạn [i..j], giữ hoặc đảo chiều, đặt lại chỗ cũ hoặc giữa hai điểm khác.
// Gồm cả 2-opt và Or-opt; tổng cộng dồn hai chiều giúp tính mỗi phép đổi trong O(1) dù đường một chiều.
function improve(M: number[][], p: number[], deadline: number): number[] {
  const n = p.length;
  while (Date.now() < deadline) {
    const extra = [0]; // chi phí tăng thêm khi đi ngược từ đầu tới vị trí k
    for (let k = 1; k < n; k++) extra[k] = extra[k - 1] + M[p[k]][p[k - 1]] - M[p[k - 1]][p[k]];
    let gain = -1e-6, move: [number, number, number, boolean] | null = null;
    for (let i = 1; i < n - 1; i++) {
      for (let j = i; j < n - 1; j++) {
        const a = p[i - 1], s = p[i], e = p[j], b = p[j + 1];
        const reverse = extra[j] - extra[i];
        const cut = M[a][s] + M[e][b];
        const flipped = M[a][e] + M[s][b] + reverse - cut;
        if (flipped < gain) { gain = flipped; move = [i, j, i - 1, true]; }
        for (let k = 0; k < n - 1; k++) {
          if (k >= i - 1 && k <= j) continue;
          const c = p[k], d = p[k + 1], base = M[a][b] - cut - M[c][d];
          const same = base + M[c][s] + M[e][d], turned = base + M[c][e] + M[s][d] + reverse;
          if (same < gain) { gain = same; move = [i, j, k, false]; }
          if (turned < gain) { gain = turned; move = [i, j, k, true]; }
        }
      }
    }
    if (!move) break;
    const [i, j, k, turn] = move;
    const segment = p.slice(i, j + 1);
    if (turn) segment.reverse();
    const rest = [...p.slice(0, i), ...p.slice(j + 1)];
    rest.splice(k < i ? k + 1 : k + 1 - segment.length, 0, ...segment);
    p = rest;
  }
  return p;
}

// Bộ định tuyến OSRM thật. Mỗi phương tiện có địa chỉ riêng; thiếu địa chỉ thì BÁO LỖI, không bao giờ dùng đường ô tô thay thế.
// Đoạn "driving" trong URL giữ nguyên cho mọi hồ sơ (osrm-routed bỏ qua; kiểm tra lại với máy chủ thực tế khi cấu hình đi bộ/xe đẩy).
export function osrmBase(env: Record<string, string | undefined>, profile: Vehicle): string {
  const url = profile === 'car' ? env.OSRM_URL || 'https://router.project-osrm.org'
    : (profile === 'walk' ? env.OSRM_FOOT_URL : env.OSRM_CART_URL)?.trim();
  if (!url) throw new Error(`Phương tiện "${profile}" chưa được cấu hình dịch vụ bản đồ`);
  return url.replace(/\/+$/, '');
}

export function createOsrmRouter(env: Record<string, string | undefined> = process.env, fetchFn: typeof fetch = fetch): Router {
  async function call(path: string, points: LatLng[], profile: Vehicle, options: string): Promise<any> {
    const coords = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
    const res = await fetchFn(`${osrmBase(env, profile)}/${path}/v1/driving/${coords}?${options}`, {
      headers: { 'user-agent': 'waste-collection-route-planner/1.0' }, signal: AbortSignal.timeout(12_000),
    });
    const body: any = await res.json();
    if (body.code !== 'Ok') throw new Error(`OSRM ${path}: ${body.code} ${body.message ?? ''}`);
    return body;
  }
  return {
    async table(points, profile) {
      const t = await call('table', points, profile, 'annotations=distance');
      if (!Array.isArray(t.distances)) throw new Error('OSRM table: thiếu ma trận quãng đường');
      return t.distances;
    },
    async route(points, profile) {
      // continue_straight=false: cho quay đầu tại thùng, khớp với cách tính của bảng
      const { routes: [r] } = await call('route', points, profile, 'overview=full&geometries=geojson&continue_straight=false');
      return {
        distance: r.distance, duration: r.duration,
        legs: r.legs.map((l: any) => ({ distance: l.distance, duration: l.duration })),
        geometry: r.geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng] as [number, number]),
      };
    },
  };
}
