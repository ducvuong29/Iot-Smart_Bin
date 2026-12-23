// Bộ lọc dùng chung (khu vực + nguồn dữ liệu). Phần thuần để kiểm thử; provider React ở filters.tsx.
import type { SourceFilter } from './api-types.mts';

export type AppFilters = { area: number | 'none' | null; source: SourceFilter }; // area null = toàn Hà Nội

export const DEFAULT_FILTERS: AppFilters = { area: null, source: 'real' };
export const FILTER_STORAGE_KEY = 'sw.filters';

export function filterToQuery(f: AppFilters): URLSearchParams {
  const q = new URLSearchParams();
  if (f.area !== null) q.set('area', String(f.area));
  q.set('source', f.source);
  return q;
}

// JSON lưu trong sessionStorage hỏng hoặc sai kiểu thì quay về mặc định
export function parseStoredFilter(raw: string | null | undefined): AppFilters {
  if (!raw) return { ...DEFAULT_FILTERS };
  try {
    const v = JSON.parse(raw);
    const area = v?.area === 'none' ? 'none' : Number.isInteger(v?.area) && v.area > 0 ? (v.area as number) : null;
    const source: SourceFilter = v?.source === 'sim' || v?.source === 'both' || v?.source === 'real' ? v.source : 'real';
    return { area, source };
  } catch {
    return { ...DEFAULT_FILTERS };
  }
}
