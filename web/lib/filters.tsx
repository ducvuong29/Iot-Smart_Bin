'use client';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import type { SourceFilter } from './api-types.mts';
import { type AppFilters, DEFAULT_FILTERS, FILTER_STORAGE_KEY, filterToQuery, parseStoredFilter } from './filters.mts';

type Ctx = {
  filters: AppFilters;
  setArea: (area: AppFilters['area']) => void;
  setSource: (source: SourceFilter) => void;
  query: URLSearchParams;
};
const FilterContext = createContext<Ctx | null>(null);

const load = (): AppFilters => {
  try { return parseStoredFilter(sessionStorage.getItem(FILTER_STORAGE_KEY)); } catch { return { ...DEFAULT_FILTERS }; }
};

// Bộ lọc dùng chung cho danh sách, bản đồ, thống kê; giữ trong phiên (sessionStorage). Phiên mới: Toàn Hà Nội + dữ liệu thật.
// Nút "Bách khoa" / "Toàn Hà Nội" / "Vị trí của tôi" trên bản đồ KHÔNG đụng vào đây.
// Provider chỉ được gắn sau khi Shell đã chạy ở trình duyệt nên đọc sessionStorage ngay lúc khởi tạo là an toàn (không lệch hydrate).
export function AppFilterProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState<AppFilters>(load);
  // Lưu sau mỗi lần đổi; setter dùng cập nhật dạng hàm để hai lần gọi trong cùng một lượt render không ghi đè nhau
  useEffect(() => {
    try { sessionStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filters)); } catch { /* bỏ qua: trình duyệt chặn lưu trữ */ }
  }, [filters]);
  const value = useMemo<Ctx>(() => ({
    filters,
    setArea: (area) => setFilters((prev) => ({ ...prev, area })),
    setSource: (source) => setFilters((prev) => ({ ...prev, source })),
    query: filterToQuery(filters),
  }), [filters]);
  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useFilters(): Ctx {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error('useFilters phải nằm trong <Shell> (AppFilterProvider)');
  return ctx;
}
