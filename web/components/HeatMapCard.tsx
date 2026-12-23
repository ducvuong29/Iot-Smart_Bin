'use client';
import { useMemo } from 'react';
import { BinMap, type ViewRequest } from '@/components/BinMap';
import type { Heatmap, SourceFilter } from '@/lib/api';

// Bản đồ nhiệt Hà Nội: mặc định theo số lượt thu gom, chỉ vẽ sự kiện có toạ độ đã lưu lúc thu.
export function HeatMapCard({ heat, source }: { heat: Heatmap | null; source: SourceFilter }) {
  const layer = useMemo(() => (heat ? { points: heat.points, unit: heat.unit } : null), [heat]);
  const max = heat ? Math.max(0, ...heat.points.map((p) => p.count)) : 0;
  // Có điểm: thu phóng vừa các điểm (một điểm thì ở mức đường phố); không có điểm: nội thành Hà Nội.
  // Chưa tải xong thì chưa gửi yêu cầu nào (hai yêu cầu liền nhau thì Leaflet bỏ yêu cầu sau khi đang zoom).
  const view = useMemo<ViewRequest | undefined>(() => {
    if (!heat) return undefined;
    const pts = heat.points;
    if (!pts.length) return { kind: 'hanoi', nonce: 1 };
    const lats = pts.map((p) => p.lat); const lngs = pts.map((p) => p.lng);
    const b: [[number, number], [number, number]] = [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]];
    // nonce theo chính vùng điểm: dữ liệu tự làm mới mà vùng không đổi thì không giật khung nhìn người dùng đang xem
    const nonce = [...b.flat().join()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
    return { kind: 'bounds', nonce, bounds: b };
  }, [heat]);
  return (
    <div className="card">
      <h2>Bản đồ nhiệt thu gom {source !== 'real' && <span className="badge-sim">Mô phỏng</span>}</h2>
      <p className="muted">
        Màu và độ đậm của vòng tròn tăng theo số {heat?.unit ?? 'lượt thu gom'} tại mỗi điểm (đơn vị: {heat?.unit ?? 'lượt thu gom'}).
        Chỉ tính lượt có toạ độ lưu lúc thu.
      </p>
      <BinMap bins={[]} heat={layer} height="clamp(320px, 50vh, 520px)" viewRequest={view} />
      {heat && (
        <ul className="muted" style={{ marginTop: 8 }}>
          <li>Có toạ độ: {heat.total - heat.missing_location} {heat.unit} tại {heat.points.length} điểm{max > 0 ? `, điểm đông nhất ${max} ${heat.unit}` : ''}.</li>
          <li>Thiếu vị trí (không vẽ được): {heat.missing_location} {heat.unit}{heat.missing_location > 0 ? '. Bản ghi cũ chưa lưu vị trí lúc thu.' : '.'}</li>
        </ul>
      )}
      {heat && heat.points.length === 0 && <p role="status">Chưa có lượt thu gom nào có toạ độ trong kỳ này.</p>}
    </div>
  );
}
