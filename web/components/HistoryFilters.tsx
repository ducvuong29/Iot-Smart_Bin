'use client';
import { type Bin, METHOD_LABEL, useLive } from '@/lib/api';
import { FilterBar } from './FilterBar';
import { type HistoryLocal, METHODS, PRESET_LABEL } from './HistoryQuery';

type Props = { local: HistoryLocal; area: number | 'none' | null; source: string; onChange: (p: Partial<HistoryLocal>) => void };

// Thanh lọc nhật ký: khu vực/nguồn (dùng chung) + thời gian, thùng, người thực hiện, phương thức
export function HistoryFilters({ local, area, source, onChange }: Props) {
  const { data: bins } = useLive<Bin[]>(`/bins?source=${source}${area === null ? '' : `&area=${area}`}`);
  const { data: users } = useLive<{ id: number; name: string }[]>('/users');
  return (
    <>
      <FilterBar>
        <label>Thùng
          <select value={local.bin} onChange={(e) => onChange({ bin: e.target.value })}>
            <option value="">Tất cả thùng</option>
            {bins?.map((b) => <option key={b.id} value={b.id}>{b.code} - {b.name}</option>)}
          </select>
        </label>
        <label>Người thực hiện
          <select value={local.actor} onChange={(e) => onChange({ actor: e.target.value })}>
            <option value="">Tất cả</option>
            <option value="auto">Tự động (không có người)</option>
            {users?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
      </FilterBar>
      <div className="filterbar">
        <div role="group" aria-label="Khoảng thời gian" className="segmented">
          {(Object.keys(PRESET_LABEL) as HistoryLocal['preset'][]).map((p) => (
            <button key={p} type="button" aria-pressed={local.preset === p} onClick={() => onChange({ preset: p })}>{PRESET_LABEL[p]}</button>
          ))}
        </div>
        {local.preset === 'custom' && (
          <>
            <label>Từ ngày<input type="date" value={local.from} onChange={(e) => onChange({ from: e.target.value })} /></label>
            <label>Đến ngày<input type="date" value={local.to} min={local.from} onChange={(e) => onChange({ to: e.target.value })} /></label>
          </>
        )}
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="muted">Phương thức</legend>
          <div className="row">
            {METHODS.map((m) => (
              <label key={m} className="row" style={{ gap: 4 }}>
                <input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={local.method.includes(m)}
                  onChange={(e) => onChange({ method: e.target.checked ? [...local.method, m] : local.method.filter((x) => x !== m) })} />
                {METHOD_LABEL[m]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {local.hour && (
        <p className="row">
          <button type="button" aria-label="Bỏ lọc giờ" onClick={() => onChange({ hour: '' })}>Giờ {local.hour}h–{Number(local.hour) + 1}h ✕</button>
        </p>
      )}
      {local.preset === 'custom' && !(local.from && local.to && local.from <= local.to) &&
        <p className="error" role="alert">Chọn đủ ngày bắt đầu và ngày kết thúc (ngày bắt đầu không sau ngày kết thúc).</p>}
    </>
  );
}
