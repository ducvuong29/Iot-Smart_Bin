// Bộ lọc dùng chung cho nhật ký thu gom, xuất file, thống kê, bản đồ nhiệt và tổng quan.
// buildCollectionWhere (SQL) và eventMatches (JS) là hai cách viết của CÙNG một điều kiện: sửa cái này phải sửa cái kia.
import { z } from 'zod';
import { FilterError, type Period, resolvePeriod } from './period.ts';
import type { SourceFilter } from './types.ts';

export const METHODS = ['AUTO_DETECT', 'BUTTON', 'MANUAL'] as const;
export type CollectionMethod = (typeof METHODS)[number];

export type CollectionFilter = {
  period: Period;
  area: number | 'none' | null;       // null = toàn Hà Nội
  bin: number | null;
  actor: number | 'auto' | null;
  methods: CollectionMethod[] | null; // null = mọi phương thức
  source: SourceFilter;
  hour: number | null;                // 0-23 theo giờ của period.tz (VN); null = cả ngày
};

const int = z.string().regex(/^\d{1,9}$/, 'Giá trị phải là số nguyên').transform(Number);
const schema = z.object({
  preset: z.enum(['today', 'yesterday', '7d', '30d', 'custom']).optional(),
  from: z.string().optional(), to: z.string().optional(),
  area: z.union([z.literal('none'), int]).optional(),
  bin: int.optional(),
  actor: z.union([z.literal('auto'), int]).optional(),
  method: z.string().optional(),
  source: z.enum(['real', 'sim', 'both']).default('real'),
  hour: z.string().regex(/^([01]?\d|2[0-3])$/, 'Giờ phải từ 0 đến 23').transform(Number).optional(),
});

const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);

export function parseCollectionFilter(query: Record<string, unknown>, now: Date, tz: string): CollectionFilter {
  const raw = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, first(v)]).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new FilterError(`Bộ lọc không hợp lệ (${issue.path.join('.') || 'query'}): ${issue.message}`);
  }
  const p = parsed.data;
  let methods: CollectionMethod[] | null = null;
  if (p.method) {
    const list = p.method.split(',').map((m) => m.trim()).filter(Boolean);
    const bad = list.find((m) => !(METHODS as readonly string[]).includes(m));
    if (bad) throw new FilterError(`Phương thức không hợp lệ: ${bad}`);
    methods = list.length ? [...new Set(list)] as CollectionMethod[] : null;
  }
  return {
    period: resolvePeriod({ preset: p.preset, from: p.from, to: p.to }, now, tz),
    area: p.area ?? null, bin: p.bin ?? null, actor: p.actor ?? null, methods, source: p.source, hour: p.hour ?? null,
  };
}

export const sourceValues = (s: SourceFilter): string[] => (s === 'real' ? ['REAL'] : s === 'sim' ? ['SIMULATED'] : ['REAL', 'SIMULATED']);

// Bản ghi cũ (snapshot_at NULL) lấy khu vực hiện tại của thùng; bản ghi mới giữ khu vực lúc thu (kể cả NULL = chưa gán)
export const AREA_EXPR = 'CASE WHEN e.snapshot_at IS NULL THEN b.area_id ELSE e.area_id END';

// Bí danh: e = collection_events, b = bins. startIdx = chỉ số $ đầu tiên còn trống.
export function buildCollectionWhere(f: CollectionFilter, startIdx = 1): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const add = (v: unknown) => `$${startIdx + params.push(v) - 1}`;
  const where = [`b.status <> 'DELETED'`, `e.collected_at >= ${add(f.period.start)}`, `e.collected_at < ${add(f.period.end)}`];
  if (f.area === 'none') where.push(`${AREA_EXPR} IS NULL`);
  else if (f.area !== null) where.push(`${AREA_EXPR} = ${add(f.area)}`);
  if (f.bin !== null) where.push(`e.bin_id = ${add(f.bin)}`);
  if (f.actor === 'auto') where.push('COALESCE(e.user_id, e.confirmed_by) IS NULL');
  else if (f.actor !== null) where.push(`COALESCE(e.user_id, e.confirmed_by) = ${add(f.actor)}`);
  if (f.methods) where.push(`e.methods && ${add(f.methods)}::text[]`);
  where.push(`COALESCE(e.source, b.source) = ANY(${add(sourceValues(f.source))}::text[])`);
  if (f.hour !== null) where.push(`extract(hour from e.collected_at AT TIME ZONE ${add(f.period.tz)})::int = ${add(f.hour)}`);
  return { sql: where.join(' AND '), params };
}

export type FilterableEvent = {
  bin_id: number; bin_status: string; bin_area_id: number | null; bin_source: 'REAL' | 'SIMULATED';
  collected_at: Date | number; snapshot_at: Date | number | null; area_id: number | null; source: 'REAL' | 'SIMULATED' | null;
  user_id: number | null; confirmed_by: number | null; methods: string[];
};

// Cách viết bằng JS của buildCollectionWhere, dùng làm chuẩn đối chiếu trong kiểm thử
export function eventMatches(e: FilterableEvent, f: CollectionFilter): boolean {
  if (e.bin_status === 'DELETED') return false;
  const t = +e.collected_at;
  if (t < +f.period.start || t >= +f.period.end) return false;
  const area = e.snapshot_at === null ? e.bin_area_id : e.area_id;
  if (f.area === 'none' && area !== null) return false;
  if (typeof f.area === 'number' && area !== f.area) return false;
  if (f.bin !== null && e.bin_id !== f.bin) return false;
  const actor = e.user_id ?? e.confirmed_by;
  if (f.actor === 'auto' && actor !== null) return false;
  if (typeof f.actor === 'number' && actor !== f.actor) return false;
  if (f.methods && !e.methods.some((m) => (f.methods as string[]).includes(m))) return false;
  if (f.hour !== null && hourOf(t, f.period.tz) !== f.hour) return false;
  return sourceValues(f.source).includes(e.source ?? e.bin_source);
}

// Giờ (0-23) của thời điểm t theo múi giờ tz, cùng nghĩa với extract(hour ... AT TIME ZONE tz)
export function hourOf(t: number, tz: string): number {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(t);
  return Number(h);
}
