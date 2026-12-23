// POST /api/route (lập tuyến) và GET /api/route/capabilities. Logic nằm ở core/route-plan.ts; file này chỉ nạp thùng và trả lời HTTP.
import express from 'express';
import { z } from 'zod';
import { binSummaries } from '../state.ts';
import { EXACT_STOPS, MAX_STOPS, createOsrmRouter } from '../route.ts';
import { PlanFailure, planTrip, routeProfiles } from '../core/route-plan.ts';
import type { PlanStop, Router } from '../core/route-plan.ts';
import type { PlanError, PlanResponse, Unreachable } from '../core/types.ts';

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const planInput = z.object({
  start: point, end: point,
  bin_ids: z.array(z.number().int().positive()).max(5000),
  mode: z.enum(['shortest', 'urgent', 'smart']).default('shortest'), // Thông minh không bao giờ là mặc định
  vehicle: z.enum(['car', 'walk', 'cart']).default('car'),
  compare: z.boolean().optional(),
});

export type RouteDeps = {
  router: Router; env: Record<string, string | undefined>; now?: () => number; searchMs?: number;
  // Trả các thùng ACTIVE theo id; id không có trong kết quả (ẩn/đã xoá/không tồn tại) bị báo NOT_AVAILABLE
  loadBins: (ids: number[]) => Promise<PlanStop[]>;
};

export async function handlePlan(deps: RouteDeps, raw: unknown): Promise<{ status: number; body: PlanResponse | PlanError }> {
  const parsed = planInput.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { error: parsed.error.issues[0].message, code: 'BAD_INPUT', retryable: false } };
  const { start, end, mode, vehicle, compare } = parsed.data;
  const ids = [...new Set(parsed.data.bin_ids)];
  if (!ids.length) return { status: 400, body: { error: 'Chưa chọn thùng nào', code: 'NO_STOPS', retryable: false } };
  const missing: Unreachable[] = [];
  try {
    const found = await deps.loadBins(ids);
    const known = new Set(found.map((b) => b.id));
    for (const id of ids) {
      if (!known.has(id)) missing.push({ bin_id: id, code: null, name: null, reason: 'NOT_AVAILABLE', message: 'Thùng không tồn tại, đã ẩn hoặc đã xoá' });
    }
    const plan = await planTrip(deps.router, {
      start, end, stops: found.filter((b) => ids.includes(b.id)), mode, vehicle, compare, env: deps.env,
      now: (deps.now ?? Date.now)(), searchMs: deps.searchMs,
    });
    if (missing.length) { plan.unreachable.push(...missing); plan.warnings.push(`${missing.length} thùng không khả dụng, xem lý do từng thùng`); }
    return { status: 200, body: plan };
  } catch (e) {
    if (e instanceof PlanFailure) {
      if (missing.length) e.payload.error += ` (${missing.length} thùng không khả dụng)`;
      return { status: e.status, body: e.payload };
    }
    console.error('[tim duong]', (e as Error).message);
    return { status: 502, body: { error: 'Không lập được tuyến do lỗi hệ thống. Danh sách thùng đã chọn được giữ nguyên, hãy thử lại.', code: 'ROUTER_UNAVAILABLE', retryable: true } };
  }
}

export function createRouteApi(deps: RouteDeps) {
  const api = express.Router();
  api.get('/capabilities', (_req, res) => {
    res.json({ vehicles: routeProfiles(deps.env), modes: ['shortest', 'urgent', 'smart'], max_stops: MAX_STOPS, exact_stops: EXACT_STOPS });
  });
  api.post('/', async (req, res) => {
    const { status, body } = await handlePlan(deps, req.body);
    res.status(status).json(body);
  });
  return api;
}

export const routeApi = createRouteApi({
  router: createOsrmRouter(process.env), env: process.env,
  loadBins: async (ids) => (await binSummaries()).filter((b) => ids.includes(b.id)).map((b) => ({
    id: b.id, code: b.code, name: b.name, lat: b.lat, lng: b.lng, full_since: b.full_since, fill_pct: b.fill_pct, eta: b.eta, state: b.state,
  })),
});
