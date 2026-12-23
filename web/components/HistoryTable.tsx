'use client';
import { METHOD_LABEL, type CollectionRow, fmtPct } from '@/lib/api';
import { PendingBadge, SourceBadge } from './Shell';
import { fmtVn } from './HistoryQuery';

export const actorLabel = (r: CollectionRow) => r.actor_name ?? 'Tự động';

export function FillAfter({ r }: { r: CollectionRow }) {
  return r.verification === 'PENDING' ? <PendingBadge kind="verify" /> : <>{fmtPct(r.fill_after)}</>;
}

export function HistoryTable({ rows, selectedId, onSelect }: { rows: CollectionRow[]; selectedId: number | null; onSelect: (r: CollectionRow) => void }) {
  return (
    <div className="table-box" style={{ maxHeight: 'none' }}>
      <table className="history-table">
        <thead>
          <tr><th>Thời điểm</th><th>Thùng</th><th className="h-area">Khu vực</th><th className="h-method">Phương thức</th><th>Người thực hiện</th><th>Trước</th><th>Sau</th><th>Nguồn</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} aria-selected={selectedId === r.id} style={selectedId === r.id ? { background: 'var(--primary-soft)' } : undefined}>
              <td className="nowrap">{fmtVn(r.collected_at)}</td>
              <td><span className="cell-name">{r.bin_name}</span> <span className="muted nowrap">{r.bin_code}</span></td>
              <td className="h-area">{r.area_name ?? 'Chưa gán'}{r.snapshot === 'LEGACY' && <span className="muted" title="Bản ghi cũ thiếu dữ liệu vị trí"> *</span>}</td>
              <td className="h-method">{METHOD_LABEL[r.method] ?? r.method}</td>
              <td>{actorLabel(r)}</td>
              <td className="num">{fmtPct(r.fill_before)}</td>
              <td className="num"><FillAfter r={r} /></td>
              <td><SourceBadge source={r.source} /></td>
              <td><button type="button" className="sm" onClick={() => onSelect(r)} aria-label={`Chi tiết lượt thu gom thùng ${r.bin_code}`}>Chi tiết</button></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="muted">Không có lượt thu gom nào trong bộ lọc này</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
