// Tổng quan: số liệu hiện tại của thùng + số lượt thu gom trong ngày (cùng bộ lọc với nhật ký). ADMIN và COLLECTOR.
import express from 'express';
import type { Overview } from '../../../web/lib/api-types.mts';
import { q } from '../db.ts';
import { buildCollectionWhere, parseCollectionFilter } from '../core/collection-filter.ts';
import { summarizeBins } from '../core/bin-filter.ts';
import { FilterError } from '../core/period.ts';
import { binSummaries } from '../state.ts';

export const overviewApi = express.Router();
const TZ = () => process.env.TZ_NAME || 'Asia/Ho_Chi_Minh';
type Totals = Overview['totals'];
type Src = 'REAL' | 'SIMULATED';

overviewApi.get('/', async (req, res) => {
  try {
    // Chỉ lấy area/source từ query; kỳ cố định là hôm nay (giờ Việt Nam). Mặc định nguồn thật.
    const f = parseCollectionFilter({ preset: 'today', area: req.query.area, source: req.query.source }, new Date(), TZ());
    const w = buildCollectionWhere(f);
    const [bins, today, [{ bins: todayBins }], incidents, areaRow] = await Promise.all([
      binSummaries({ area: f.area, source: f.source }),
      q<{ source: Src; events: number; bins: number }>(
        `SELECT COALESCE(e.source, b.source) AS source, count(*)::int AS events, count(DISTINCT e.bin_id)::int AS bins
         FROM collection_events e JOIN bins b ON b.id = e.bin_id WHERE ${w.sql} GROUP BY 1`, w.params),
      q<{ bins: number }>(
        `SELECT count(DISTINCT e.bin_id)::int AS bins FROM collection_events e JOIN bins b ON b.id = e.bin_id WHERE ${w.sql}`, w.params),
      q<{ source: Src; n: number }>(
        `SELECT b.source, count(*)::int AS n FROM incident_reports r JOIN bins b ON b.id = r.bin_id
         WHERE r.status <> 'DONE' AND b.status <> 'DELETED' AND b.source = ANY($1::text[])
           AND ($2::text IS NULL OR ($2 = 'none' AND b.area_id IS NULL) OR b.area_id::text = $2) GROUP BY 1`,
        [f.source === 'real' ? ['REAL'] : f.source === 'sim' ? ['SIMULATED'] : ['REAL', 'SIMULATED'], f.area === null ? null : String(f.area)]),
      typeof f.area === 'number' ? q<{ name: string }>('SELECT name FROM areas WHERE id = $1', [f.area]) : Promise.resolve([]),
    ]);

    const totalsFor = (src: Src | null): Totals => {
      const t = summarizeBins(bins.filter((b) => src === null || b.source === src));
      const ev = today.filter((r) => src === null || r.source === src);
      return {
        ...t,
        open_incidents: incidents.filter((r) => src === null || r.source === src).reduce((s, r) => s + r.n, 0),
        collected_today_events: ev.reduce((s, r) => s + r.events, 0),
        collected_today_bins: src === null ? todayBins : ev.reduce((s, r) => s + r.bins, 0),
      };
    };
    const body: Overview = {
      filter: { area: f.area === 'none' ? 'Chưa gán khu vực' : (areaRow[0]?.name ?? null), source: f.source },
      updated_at: new Date().toISOString(),
      totals: totalsFor(null),
      by_source: f.source === 'both' ? { REAL: totalsFor('REAL'), SIMULATED: totalsFor('SIMULATED') } : null,
    };
    res.json(body);
  } catch (e) {
    if (e instanceof FilterError) return res.status(400).json({ error: e.message });
    throw e;
  }
});
