'use client';
import Link from 'next/link';
import { METHOD_LABEL, type CollectionRow, fmtPct } from '@/lib/api';
import { fmtVn } from './HistoryQuery';
import { FillAfter, actorLabel } from './HistoryTable';
import { SourceBadge } from './Shell';

const AFTER_SOURCE = { EVENT: 'ghi nhận cùng lượt thu', NEXT_SAMPLE: 'số đo hợp lệ kế tiếp sau lượt thu' } as const;

export function HistoryDetail({ row: r, onClose }: { row: CollectionRow; onClose: () => void }) {
  const hasPin = r.lat !== null && r.lng !== null;
  return (
    <section className="card" aria-label="Chi tiết lượt thu gom" style={{ margin: 0 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Lượt thu gom #{r.id}</h2>
        <button type="button" onClick={onClose}>Đóng</button>
      </div>
      {r.snapshot === 'LEGACY' && (
        <p className="badge-sim" role="note" style={{ marginTop: 10 }}>
          Bản ghi cũ thiếu dữ liệu vị trí lúc thu: khu vực hiển thị theo thông tin hiện tại của thùng, địa chỉ và ghim có thể không đúng thời điểm đó.
        </p>
      )}
      <dl style={{ marginTop: 12 }}>
        <dt>Thời điểm</dt><dd>{fmtVn(r.collected_at)} (giờ Việt Nam)</dd>
        <dt>Thùng</dt><dd><Link href={`/bins/${r.bin_id}`}>{r.bin_code} - {r.bin_name}</Link> <SourceBadge source={r.source} /></dd>
        <dt>Khu vực (lúc thu)</dt><dd>{r.area_name ?? 'Chưa gán khu vực'}</dd>
        <dt>Địa chỉ (lúc thu)</dt><dd>{r.address ?? (r.snapshot === 'LEGACY' ? 'Không có dữ liệu' : 'Chưa có địa chỉ')}</dd>
        <dt>Ghim</dt>
        <dd>{hasPin
          ? <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=19/${r.lat}/${r.lng}`} target="_blank" rel="noreferrer">{r.lat?.toFixed(6)}, {r.lng?.toFixed(6)}</a>
          : 'Chưa có vị trí'}</dd>
        <dt>Mức đầy trước</dt><dd>{r.fill_before === null ? 'Không có số đo' : fmtPct(r.fill_before)}</dd>
        <dt>Mức đầy sau</dt>
        <dd><FillAfter r={r} />{r.fill_after_source && r.verification === 'VERIFIED' && <span className="muted"> ({AFTER_SOURCE[r.fill_after_source]})</span>}
          {r.verification === 'PENDING' && <span className="muted"> chưa có số đo hợp lệ sau lượt thu</span>}</dd>
        <dt>Phương thức</dt><dd>{(r.methods.length ? r.methods : [r.method]).map((m) => METHOD_LABEL[m] ?? m).join(', ')}</dd>
        <dt>Người xác nhận</dt><dd>{r.actor_name ?? 'Không có (hệ thống tự phát hiện, chưa có người xác nhận)'}</dd>
        {r.task_id !== null && <><dt>Nhiệm vụ</dt><dd>#{r.task_id}{r.has_task_photos ? ' - có ảnh minh chứng' : ' - chưa có ảnh'}</dd></>}
        {r.trip_id !== null && <><dt>Chuyến</dt><dd><Link href={`/trips/${r.trip_id}`}>#{r.trip_id}</Link></dd></>}
        {r.review_note && <><dt>Ghi chú</dt><dd>{r.review_note}</dd></>}
      </dl>
      <p className="muted" style={{ marginBottom: 0 }}>Người thực hiện: {actorLabel(r)}</p>
    </section>
  );
}
