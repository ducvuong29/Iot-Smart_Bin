'use client';
import type { ReactNode } from 'react';
import { type Area, SOURCE_FILTER_LABEL, type SourceFilter, useLive } from '@/lib/api';
import { useFilters } from '@/lib/filters';

const SOURCES: SourceFilter[] = ['real', 'sim', 'both'];

// Thanh lọc dùng chung: khu vực + nguồn dữ liệu. children: phần lọc riêng của từng trang.
export function FilterBar({ children }: { children?: ReactNode }) {
  const { filters, setArea, setSource } = useFilters();
  const { data: areas } = useLive<Area[]>('/areas', undefined, { socket: false }); // danh sách khu vực hiếm đổi: không tải lại theo từng bản tin cảm biến
  return (
    <div className="filterbar">
      <label>Khu vực
        <select value={filters.area === null ? '' : String(filters.area)}
          onChange={(e) => setArea(e.target.value === '' ? null : e.target.value === 'none' ? 'none' : Number(e.target.value))}>
          <option value="">Toàn Hà Nội</option>
          {areas?.map((a) => <option key={a.id} value={a.id}>{a.name}{a.bin_count === undefined ? "" : ` (${a.bin_count})`}</option>)}
          <option value="none">Chưa gán khu vực</option>
        </select>
      </label>
      <div role="group" aria-label="Nguồn dữ liệu" className="segmented">
        {SOURCES.map((s) => (
          <button key={s} type="button" aria-pressed={filters.source === s} onClick={() => setSource(s)}>{SOURCE_FILTER_LABEL[s]}</button>
        ))}
      </div>
      {filters.source !== 'real' && <span className="badge-sim" role="status">Mô phỏng: dữ liệu giả lập, không phải thùng thật</span>}
      {children}
    </div>
  );
}
