// Bộ lập tuyến: nhận Router (tiêm vào, không gọi mạng trực tiếp) và trả PlanResponse hoặc ném PlanFailure. Thuần, kiểm thử bằng Router giả.
import { bestOrder, EXACT_STOPS, MAX_STOPS, SEARCH_MS } from '../route.ts';
import { partitionReachable, smartOrder, splitStops, urgency, urgentOrder } from './route-order.ts';
import type { OrderBin } from './route-order.ts';
import type { LatLng, ModeMetrics, PlanError, PlanResponse, RouteMode, Unreachable, Vehicle, VehicleInfo } from './types.ts';

export type RouteResult = { distance: number; duration: number; legs: { distance: number; duration: number }[]; geometry: [number, number][] };
export type Router = {
  table(points: LatLng[], profile: Vehicle): Promise<(number | null)[][]>;
  route(points: LatLng[], profile: Vehicle): Promise<RouteResult>;
};
export type PlanStop = {
  id: number; code: string | null; name: string | null; lat: number | null; lng: number | null;
  full_since?: Date | number | null; fill_pct?: number | null; eta?: number | null; state?: string;
};
export type PlanInput = {
  start: LatLng; end: LatLng; stops: PlanStop[]; mode: RouteMode; vehicle: Vehicle;
  env: Record<string, string | undefined>; now: number; searchMs?: number; compare?: boolean;
};

export class PlanFailure extends Error {
  payload: PlanError;
  status: number;
  constructor(payload: PlanError, status = 400) {
    super(payload.error);
    this.payload = payload;
    this.status = status;
  }
}

const LABELS: Record<Vehicle, string> = { car: 'Ô tô', walk: 'Đi bộ', cart: 'Xe đẩy' };
const ENV_KEY: Record<Exclude<Vehicle, 'car'>, string> = { walk: 'OSRM_FOOT_URL', cart: 'OSRM_CART_URL' };

// Phương tiện chỉ khả dụng khi môi trường cấu hình dịch vụ bản đồ cho nó (ô tô luôn có). Nhãn lấy từ phương tiện được yêu cầu.
export function routeProfiles(env: Record<string, string | undefined>): VehicleInfo[] {
  return (['car', 'walk', 'cart'] as Vehicle[]).map((id) => {
    const key = id === 'car' ? null : ENV_KEY[id];
    const available = key === null || !!env[key]?.trim();
    return { id, label: LABELS[id], available, reason: available ? null : 'Chưa có dịch vụ chỉ đường cho phương tiện này. Hãy báo quản trị viên nếu cần dùng.' };
  });
}

const fail = (error: string, code: PlanError['code'], status: number, extra: Partial<PlanError> = {}) =>
  new PlanFailure({ error, code, retryable: code === 'ROUTER_UNAVAILABLE', ...extra }, status);
const routerDown = (e: unknown) => {
  console.error('[tim duong]', (e as Error)?.message);
  return fail('Không tìm được đường: máy chủ bản đồ không phản hồi hoặc trả dữ liệu lỗi. Danh sách thùng đã chọn được giữ nguyên, hãy thử lại.', 'ROUTER_UNAVAILABLE', 502);
};
const hasCoords = (s: PlanStop) => typeof s.lat === 'number' && typeof s.lng === 'number' && Number.isFinite(s.lat) && Number.isFinite(s.lng);

export async function planTrip(router: Router, input: PlanInput): Promise<PlanResponse> {
  const { start, end, mode, vehicle, now } = input;
  const searchMs = input.searchMs ?? SEARCH_MS;
  const profile = routeProfiles(input.env).find((p) => p.id === vehicle);
  if (!profile?.available) throw fail(profile?.reason ?? 'Phương tiện không hợp lệ', 'VEHICLE_UNAVAILABLE', 400);

  const unreachable: Unreachable[] = [];
  const seen = new Set<number>();
  const located: (PlanStop & { lat: number; lng: number })[] = [];
  for (const s of input.stops) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    if (hasCoords(s)) located.push(s as PlanStop & { lat: number; lng: number });
    else unreachable.push({ bin_id: s.id, code: s.code, name: s.name, reason: 'NO_COORDINATES', message: 'Thùng chưa có vị trí nên không đưa vào tuyến; hãy cập nhật vị trí trong trang quản trị' });
  }
  if (!located.length) throw fail(`Không có thùng nào có vị trí để lập tuyến (${unreachable.length} thùng bị loại, xem lý do)`, 'NO_STOPS', 400);
  if (located.length > MAX_STOPS) {
    throw fail(`Mỗi tuyến tối đa ${MAX_STOPS} thùng; đã chọn ${located.length}. Hãy chia thành các nhóm gần nhau`, 'TOO_MANY_STOPS', 400,
      { max_stops: MAX_STOPS, suggested_chunks: splitStops(located.map((s) => s.id), located, MAX_STOPS) });
  }

  // Bảng quãng đường theo đường thật cho đúng phương tiện; lỗi dịch vụ -> ROUTER_UNAVAILABLE (có thể thử lại)
  let raw: (number | null)[][];
  try {
    raw = await router.table([start, ...located, end], vehicle);
    if (!Array.isArray(raw) || raw.length !== located.length + 2 || raw.some((r) => !Array.isArray(r) || r.length !== located.length + 2)) throw new Error('ma trận sai kích thước');
  } catch (e) { throw routerDown(e); }
  const cell = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const clean = raw.map((r) => r.map(cell));
  const { usable, unreachable: lost } = partitionReachable(clean);
  for (const l of lost) {
    const s = located[l.index - 1];
    unreachable.push({ bin_id: s.id, code: s.code, name: s.name, reason: l.reason, message: 'Không có đường tới thùng này (hoặc từ thùng tới điểm cuối) theo phương tiện đã chọn' });
  }
  if (!usable.length) throw fail('Không thùng nào tới được bằng đường đã chọn, xem lý do từng thùng', 'NO_STOPS', 400);

  const keep = [0, ...usable, clean.length - 1];
  const finite = keep.flatMap((i) => keep.map((j) => clean[i][j])).filter((x): x is number => x !== null);
  const big = (Math.max(0, ...finite) + 1) * keep.length; // đoạn thiếu đường giữa hai thùng: phạt rất lớn, không bao giờ được chọn nếu có cách khác
  const M = keep.map((i) => keep.map((j) => clean[i][j] ?? big));
  const penalized = keep.some((i, a) => keep.some((j, b) => a !== b && clean[i][j] === null)); // có ô bị thay bằng phạt: không còn là ngắn nhất thật
  const stops = usable.map((i) => located[i - 1]); // stops[k] <-> chỉ số k+1 trong M
  const orderBins: OrderBin[] = stops.map((s, k) => ({ index: k + 1, id: s.id, state: s.state, full_since: s.full_since, fill_pct: s.fill_pct, eta: s.eta }));
  const urg = [0, ...orderBins.map((b) => urgency(b, now)), 0];
  const fullIdx = orderBins.filter((b) => b.state === 'FULL').map((b) => b.index);

  const shortest = bestOrder(M, EXACT_STOPS, searchMs);
  const orders: Record<RouteMode, number[]> = {
    shortest: shortest.order,
    urgent: mode === 'urgent' || input.compare ? urgentOrder(orderBins, now) : [],
    smart: mode === 'smart' || input.compare ? smartOrder(M, urg, { budgetMs: searchMs, seeds: [shortest.order] }) : [],
  };
  const ids = (o: number[]) => o.map((i) => stops[i - 1].id);

  const legsFor = async (order: number[]) => {
    try { return await router.route([start, ...order.map((i) => stops[i - 1]), end], vehicle); } catch (e) { throw routerDown(e); }
  };
  const chosen = await legsFor(orders[mode]);
  const metrics = (m: RouteMode, order: number[], r: RouteResult): ModeMetrics => {
    let t = 0;
    const arr = order.map((_, k) => (t += r.legs[k]?.duration ?? 0));
    const full = order.map((i, k) => (fullIdx.includes(i) ? arr[k] : null)).filter((x): x is number => x !== null);
    return {
      mode: m, order: ids(order), distance_m: r.distance, duration_s: r.duration,
      avg_arrival_full_s: full.length ? full.reduce((a, b) => a + b, 0) / full.length : null, max_arrival_full_s: full.length ? Math.max(...full) : null,
    };
  };
  let compare: ModeMetrics[] | null = null;
  if (input.compare) {
    compare = [];
    for (const m of ['shortest', 'urgent', 'smart'] as RouteMode[]) compare.push(metrics(m, orders[m], m === mode ? chosen : await legsFor(orders[m])));
  }

  const warnings: string[] = [];
  if (mode === 'shortest' && !shortest.exact) warnings.push(`Có ${usable.length} điểm trung gian (> ${EXACT_STOPS}): thứ tự là gần tối ưu, không đảm bảo ngắn nhất`);
  if (penalized) warnings.push('Có đoạn không có đường trực tiếp giữa hai thùng (đã tính phạt): thứ tự không đảm bảo ngắn nhất');
  if (mode === 'urgent') warnings.push('Chế độ Khẩn cấp ưu tiên thùng đầy lâu nhất, không tối ưu quãng đường');
  if (mode === 'smart') warnings.push('Chế độ Thông minh cân bằng độ khẩn cấp và quãng đường, không đảm bảo ngắn nhất; xem so sánh với tuyến ngắn nhất');
  if (unreachable.length) warnings.push(`${unreachable.length} thùng không đưa vào tuyến, xem lý do từng thùng`);
  const optimality = mode === 'shortest' ? (shortest.exact && !penalized ? 'EXACT' : 'HEURISTIC') : 'NOT_OPTIMIZED';
  return {
    mode, vehicle, vehicle_label: profile.label, order: ids(orders[mode]), optimality, exact: optimality === 'EXACT',
    distance_m: chosen.distance, duration_s: chosen.duration,
    legs: chosen.legs.map((l) => ({ distance_m: l.distance, duration_s: l.duration })), path: chosen.geometry,
    unreachable, warnings, compare,
  };
}
