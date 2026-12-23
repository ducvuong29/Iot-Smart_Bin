// Lọc và tổng hợp danh sách thùng theo khu vực / nguồn / trạng thái. KHÔNG lọc theo khung nhìn hay khuôn viên.
import type { OverviewTotals, SourceFilter, State } from './types.ts';

export type BinFilterOpts = {
  area?: number | 'none' | null;     // null/undefined = toàn Hà Nội
  source?: SourceFilter;             // mặc định both
  state?: (State | 'needs')[];       // 'needs' = FULL hoặc WARN
  missingLocation?: boolean;
};
type Filterable = { area_id: number | null; source: 'REAL' | 'SIMULATED'; state: State; lat: number | null; lng: number | null };

export function filterBins<T extends Filterable>(bins: T[], o: BinFilterOpts = {}): T[] {
  const source = o.source ?? 'both';
  return bins.filter((b) => {
    if (o.area === 'none' ? b.area_id !== null : typeof o.area === 'number' && b.area_id !== o.area) return false;
    if (source === 'real' && b.source !== 'REAL') return false;
    if (source === 'sim' && b.source !== 'SIMULATED') return false;
    if (o.state?.length && !o.state.some((s) => (s === 'needs' ? b.state === 'FULL' || b.state === 'WARN' : b.state === s))) return false;
    if (o.missingLocation && b.lat !== null && b.lng !== null) return false;
    return true;
  });
}

// Các số lấy từ danh sách thùng; open_incidents và collected_today_* do route /overview bổ sung từ CSDL
export function summarizeBins(bins: (Filterable & { open_alerts: string[] })[]): OverviewTotals {
  return {
    bins: bins.length,
    needs_collection: bins.filter((b) => b.state === 'FULL' || b.state === 'WARN').length,
    offline: bins.filter((b) => b.state === 'OFFLINE').length,
    open_alerts: bins.reduce((s, b) => s + b.open_alerts.length, 0),
    open_incidents: 0, collected_today_events: 0, collected_today_bins: 0,
    missing_location: bins.filter((b) => b.lat === null || b.lng === null).length,
  };
}
