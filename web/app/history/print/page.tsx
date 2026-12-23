'use client';
import Link from 'next/link';
import { Suspense } from 'react';
import { type Area, type CollectionRow, METHOD_LABEL, SOURCE_LABEL, fmtPct, useLive } from '@/lib/api';
import { describePeriod, downloadExport, fmtVn, useHistoryQuery } from '@/components/HistoryQuery';
import { Shell } from '@/components/Shell';

const PRINT_MAX = 5000;
type Exported = { rows: CollectionRow[]; total: number; truncated: boolean };

// Ẩn thanh điều hướng và nút khi in; người dùng chọn "Lưu thành PDF" trong hộp thoại in của trình duyệt
const PRINT_CSS = `@media print {
  .sidenav, .mobilebar, .scrim, .no-print { display: none !important; }
  main { margin: 0 !important; padding: 0 !important; } .page { padding: 0 !important; max-width: none !important; }
  .print-table { font-size: 11px; } .print-table th, .print-table td { padding: 3px 5px; border: 1px solid #999; }
  .print-table tr { break-inside: avoid; } .print-table thead { display: table-header-group; }
}`;

function Print() {
  const { local, ready, valid, qs, fullQs, area, source } = useHistoryQuery();
  const { data, error } = useLive<Exported>(ready && valid ? `/collections/export?${qs}&format=json` : null, undefined, { socket: false, poll: false });
  const { data: areas } = useLive<Area[]>('/areas', undefined, { socket: false });
  const rows = data?.rows.slice(0, PRINT_MAX) ?? [];
  const capped = !!data && (data.truncated || data.rows.length > PRINT_MAX || data.total > PRINT_MAX);
  const pending = rows.filter((r) => r.verification === 'PENDING').length;
  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="page-head no-print">
        <h1>In nhật ký thu gom</h1>
        <div className="row">
          <Link className="btn" href={`/history?${fullQs}`}>Quay lại nhật ký</Link>
          <button type="button" className="primary" disabled={!data} onClick={() => window.print()}>In / Lưu PDF</button>
        </div>
      </div>
      <p className="muted no-print">Bấm "In / Lưu PDF", rồi chọn "Lưu thành PDF" ở mục máy in trong hộp thoại của trình duyệt.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!valid && <p className="error" role="alert">Khoảng ngày tùy chọn chưa hợp lệ.</p>}
      <h2>Nhật ký thu gom rác</h2>
      <p>
        Thời gian: {describePeriod(local)} (giờ Việt Nam). Khu vực: {area === null ? 'Toàn Hà Nội' : area === 'none' ? 'Chưa gán khu vực' : (areas?.find((a) => a.id === area)?.name ?? `mã ${area}`)}.
        Nguồn: {source === 'real' ? 'Thật' : source === 'sim' ? 'Mô phỏng' : 'Cả hai'}.
        {local.bin && ` Thùng: ${rows[0]?.bin_code ?? `#${local.bin}`}.`}
        {local.actor && ` Người thực hiện: ${local.actor === 'auto' ? 'Tự động' : (rows[0]?.actor_name ?? `#${local.actor}`)}.`}
        {local.method.length > 0 && ` Phương thức: ${local.method.map((m) => METHOD_LABEL[m]).join(', ')}.`}
        {data && ` Tổng ${data.total} lượt${pending ? `, ${pending} lượt chờ xác minh` : ''}. In lúc ${fmtVn(new Date().toISOString())}.`}
      </p>
      {capped && (
        <p className="error" role="alert">
          Chỉ in {PRINT_MAX} lượt đầu (mới nhất trước). Dùng{' '}
          <button type="button" className="link no-print" onClick={() => downloadExport(qs, 'csv')}>Xuất CSV</button>
          {' '}hoặc{' '}
          <button type="button" className="link no-print" onClick={() => downloadExport(qs, 'xlsx')}>Xuất Excel</button>
          {' '}để lấy đủ dữ liệu.
        </p>
      )}
      <div className="scroll"><table className="print-table">
        <thead>
          <tr><th>Thời điểm</th><th>Mã thùng</th><th>Tên thùng</th><th>Khu vực</th><th>Địa chỉ</th><th>Phương thức</th><th>Người thực hiện</th><th>Trước</th><th>Sau</th><th>Nguồn</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{fmtVn(r.collected_at)}</td><td>{r.bin_code}</td><td>{r.bin_name}</td>
              <td>{r.area_name ?? '—'}</td>
              <td>{r.address ?? (r.snapshot === 'LEGACY' ? 'Bản ghi cũ thiếu dữ liệu' : '—')}</td>
              <td>{(r.methods.length ? r.methods : [r.method]).map((m) => METHOD_LABEL[m] ?? m).join(', ')}</td>
              <td>{r.actor_name ?? 'Tự động'}</td>
              <td>{fmtPct(r.fill_before)}</td>
              <td>{r.verification === 'PENDING' ? 'Chờ xác minh' : fmtPct(r.fill_after)}</td>
              <td>{SOURCE_LABEL[r.source]}</td>
            </tr>
          ))}
          {data && rows.length === 0 && <tr><td colSpan={10}>Không có lượt thu gom nào trong bộ lọc này.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}

export default function Page() {
  return (
    <Shell adminOnly>
      <Suspense fallback={<p className="muted">Đang tải...</p>}><Print /></Suspense>
    </Shell>
  );
}
