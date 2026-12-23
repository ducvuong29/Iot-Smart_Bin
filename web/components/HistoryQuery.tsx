'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Preset, SourceFilter } from '@/lib/api';
import { useFilters } from '@/lib/filters';

export const METHODS = ['AUTO_DETECT', 'BUTTON', 'MANUAL'] as const;
export const PRESET_LABEL: Record<Preset, string> = {
  today: 'Hôm nay', yesterday: 'Hôm qua', '7d': '7 ngày', '30d': '30 ngày', custom: 'Tùy chọn',
};
const PRESETS = Object.keys(PRESET_LABEL) as Preset[];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type HistoryLocal = { preset: Preset; from: string; to: string; bin: string; actor: string; method: string[]; hour: string; page: number; size: number };

// Giờ Việt Nam, có giây (để phân biệt các lượt gần nhau)
export const fmtVn = (v: string) =>
  new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function parseLocal(sp: URLSearchParams): HistoryLocal {
  const p = sp.get('preset') as Preset;
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  // from/to không có preset (đường dẫn rút gọn) được hiểu là khoảng tùy chọn
  const preset = PRESETS.includes(p) ? p : DAY.test(from) && DAY.test(to) ? 'custom' : '7d';
  return {
    preset, from, to, bin: sp.get('bin') ?? '', actor: sp.get('actor') ?? '',
    method: (sp.get('method') ?? '').split(',').filter((m) => (METHODS as readonly string[]).includes(m)),
    hour: /^([01]?\d|2[0-3])$/.test(sp.get('hour') ?? '') ? String(Number(sp.get('hour'))) : '',
    page: Math.max(1, Number(sp.get('page')) || 1),
    size: [25, 50, 100, 200].includes(Number(sp.get('size'))) ? Number(sp.get('size')) : 25,
  };
}

// Khoảng tùy chọn chưa hợp lệ thì chưa gọi API
export const localValid = (l: HistoryLocal) => l.preset !== 'custom' || (DAY.test(l.from) && DAY.test(l.to) && l.from <= l.to);

// Chuỗi lọc gửi cho /collections, /collections/export (không có phân trang)
export function filterParams(l: HistoryLocal, area: number | 'none' | null, source: SourceFilter): URLSearchParams {
  const q = new URLSearchParams({ preset: l.preset, source });
  if (l.preset === 'custom') { q.set('from', l.from); q.set('to', l.to); }
  if (area !== null) q.set('area', String(area));
  if (l.bin) q.set('bin', l.bin);
  if (l.actor) q.set('actor', l.actor);
  if (l.method.length) q.set('method', l.method.join(','));
  if (l.hour) q.set('hour', l.hour);
  return q;
}

export function describePeriod(l: HistoryLocal) {
  return l.preset === 'custom' ? `${l.from} đến ${l.to}` : PRESET_LABEL[l.preset];
}

// Trạng thái bộ lọc nằm trên URL (đường dẫn từ biểu đồ thống kê mở đúng bộ lọc); khu vực + nguồn dùng chung qua context.
// Lần vào trang: area/source trên URL được nạp vào context lần lượt (mỗi lần một bước vì setter dùng giá trị render hiện tại).
export function useHistoryQuery() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { filters, setArea, setSource } = useFilters();
  const [step, setStep] = useState(0);
  const local = parseLocal(new URLSearchParams(sp.toString()));
  const ready = step >= 2;

  useEffect(() => {
    if (step === 0) {
      const a = sp.get('area');
      if (a !== null) setArea(a === 'none' ? 'none' : Number(a) > 0 ? Number(a) : null);
      setStep(1);
    } else if (step === 1) {
      const s = sp.get('source');
      if (s === 'real' || s === 'sim' || s === 'both') setSource(s);
      setStep(2);
    }
  }, [step, sp, setArea, setSource]);

  const params = filterParams(local, filters.area, filters.source);
  const qs = params.toString();
  const full = new URLSearchParams(qs);
  if (local.page > 1) full.set('page', String(local.page));
  if (local.size !== 25) full.set('size', String(local.size));
  const fullQs = full.toString();

  // Giữ URL khớp với bộ lọc đang áp dụng (chia sẻ/đánh dấu trang được)
  useEffect(() => {
    if (ready && sp.toString() !== fullQs) router.replace(`${pathname}?${fullQs}`, { scroll: false });
  }, [ready, sp, fullQs, pathname, router]);

  // Đổi khu vực/nguồn (dùng chung, không đi qua patch) thì về trang 1
  const scope = `${filters.area}|${filters.source}`;
  const prevScope = useRef(scope);
  useEffect(() => {
    if (!ready) return;
    if (prevScope.current !== scope && local.page > 1) {
      const q = new URLSearchParams(qs);
      if (local.size !== 25) q.set('size', String(local.size));
      router.replace(`${pathname}?${q}`, { scroll: false });
    }
    prevScope.current = scope;
  }, [ready, scope, local.page, local.size, qs, pathname, router]);

  const patch = useCallback((p: Partial<HistoryLocal>) => {
    const next = { ...local, page: 1, ...p };
    const q = filterParams(next, filters.area, filters.source);
    if (next.page > 1) q.set('page', String(next.page));
    if (next.size !== 25) q.set('size', String(next.size));
    router.replace(`${pathname}?${q}`, { scroll: false });
  }, [local, filters.area, filters.source, pathname, router]);

  return { local, ready, valid: localValid(local), qs, fullQs, patch, area: filters.area, source: filters.source };
}

// Tải tệp xuất có kèm token (liên kết thường không gửi được header Authorization)
export async function downloadExport(qs: string, format: 'csv' | 'xlsx') {
  const res = await fetch(`/api/collections/export?${qs}&format=${format}`, {
    headers: { authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Lỗi ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `nhat-ky-thu-gom.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}
