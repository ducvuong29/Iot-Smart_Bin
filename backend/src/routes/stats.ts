// Thống kê CAP-6: /stats/summary và /stats/heatmap. Chỉ ADMIN. GET /stats cũ vẫn khai báo trong api.ts.
import express from 'express';
import { q } from '../db.ts';
import { AREA_EXPR, buildCollectionWhere, type CollectionFilter, parseCollectionFilter } from '../core/collection-filter.ts';
import { FilterError, previousPeriod } from '../core/period.ts';
import { buildHeatmap, buildSummary, type FillHour, type StatEvent } from '../core/stats-calc.ts';
import { requireAuth } from '../auth.ts';
import { binSummaries } from '../state.ts';

export const statsApi = express.Router();
const TZ = () => process.env.TZ_NAME || 'Asia/Ho_Chi_Minh';
const adminOnly = requireAuth('ADMIN');

// Cùng bộ lọc với nhật ký thu gom (buildCollectionWhere); thêm mốc lần thu trước, mốc đầu chu kỳ đầy và trạng thái xác minh
async function fetchEvents(f: CollectionFilter): Promise<StatEvent[]> {
  const w = buildCollectionWhere(f);
  return q<StatEvent>(
    `SELECT e.id, e.bin_id, e.collected_at, e.fill_before, COALESCE(e.source, b.source) AS source,
            ${AREA_EXPR} AS area_id,
            CASE WHEN e.snapshot_at IS NULL THEN ba.name ELSE COALESCE(e.area_name, ea.name) END AS area_name,
            e.snapshot_at, e.lat, e.lng, pv.prev_at, ff.first_full_at,
            NOT EXISTS (SELECT 1 FROM telemetry t WHERE t.bin_id = e.bin_id AND t.quality = 'OK' AND NOT t.lid_open
                        AND t.fill_pct IS NOT NULL AND t.measured_at > e.collected_at) AND e.fill_after IS NULL AS pending_verification
     FROM collection_events e
     JOIN bins b ON b.id = e.bin_id
     LEFT JOIN areas ba ON ba.id = b.area_id
     LEFT JOIN areas ea ON ea.id = e.area_id
     LEFT JOIN LATERAL (SELECT max(p.collected_at) AS prev_at FROM collection_events p
       WHERE p.bin_id = e.bin_id AND p.collected_at < e.collected_at) pv ON true
     LEFT JOIN LATERAL (SELECT min(t.measured_at) AS first_full_at FROM telemetry t
       WHERE t.bin_id = e.bin_id AND t.quality = 'OK' AND NOT t.lid_open AND t.fill_pct >= b.full_pct
         AND t.measured_at > COALESCE(pv.prev_at, '-infinity') AND t.measured_at < e.collected_at) ff ON true
     WHERE ${w.sql}
     ORDER BY e.collected_at, e.id`, w.params);
}

async function countEvents(f: CollectionFilter): Promise<number> {
  const w = buildCollectionWhere(f);
  const [r] = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM collection_events e JOIN bins b ON b.id = e.bin_id WHERE ${w.sql}`, w.params);
  return r.n;
}

// Mức đầy trung bình theo giờ trong kỳ, cho các thùng khớp khu vực / nguồn / thùng
async function fetchFillByHour(f: CollectionFilter): Promise<FillHour[]> {
  const sources = f.source === 'real' ? ['REAL'] : f.source === 'sim' ? ['SIMULATED'] : ['REAL', 'SIMULATED'];
  return q<FillHour>(
    `SELECT extract(hour FROM t.measured_at AT TIME ZONE $1)::int AS hour, round(avg(t.fill_pct)::numeric, 1)::float AS avg_fill,
            count(*)::int AS samples
     FROM telemetry t JOIN bins b ON b.id = t.bin_id
     WHERE t.quality = 'OK' AND NOT t.lid_open AND t.fill_pct IS NOT NULL AND b.status <> 'DELETED'
       AND t.measured_at >= $2 AND t.measured_at < $3 AND b.source = ANY($4::text[])
       AND ($5::text IS NULL OR ($5 = 'none' AND b.area_id IS NULL) OR b.area_id::text = $5)
       AND ($6::int IS NULL OR b.id = $6)
     GROUP BY 1 ORDER BY 1`,
    [TZ(), f.period.start, f.period.end, sources, f.area === null ? null : String(f.area), f.bin]);
}

const parse = (req: express.Request) => parseCollectionFilter(req.query, new Date(), TZ());
const filterFail = (res: express.Response, e: unknown) => {
  if (e instanceof FilterError) return res.status(400).json({ error: e.message });
  throw e;
};

statsApi.get('/summary', adminOnly, async (req, res) => {
  try {
    const f = parse(req);
    // thùng ACTIVE theo bộ lọc, tại thời điểm xem (không phụ thuộc kỳ)
    const [events, previousEvents, bins, fillByHour] = await Promise.all([
      fetchEvents(f), countEvents({ ...f, period: previousPeriod(f.period) }),
      binSummaries({ area: f.area, source: f.source, id: f.bin ?? undefined }), fetchFillByHour(f),
    ]);
    res.json(buildSummary({ period: f.period, events, previousEvents, bins, fillByHour }));
  } catch (e) { filterFail(res, e); }
});

statsApi.get('/heatmap', adminOnly, async (req, res) => {
  try {
    const f = parse(req);
    res.json(buildHeatmap(await fetchEvents(f), f.period));
  } catch (e) { filterFail(res, e); }
});
