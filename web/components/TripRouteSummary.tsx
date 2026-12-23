'use client';
import { fmtDistance, fmtDuration, type ModeMetrics, type PlanResponse, type RouteMode, type Trip } from '@/lib/api';

export const TRIP_STATUS: Record<Trip['status'], string> = {
  PLANNED: 'Đã lập', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã huỷ',
};
const TRIP_DOT: Record<Trip['status'], string> = { PLANNED: 'hollow', IN_PROGRESS: 'on', COMPLETED: 'done', CANCELLED: 'off' };

// Trạng thái chuyến: chấm màu + chữ
export const TripStatus = ({ status }: { status: Trip['status'] }) => (
  <span className={`status${status === 'CANCELLED' ? ' dim' : ''}`}><span className={`dot ${TRIP_DOT[status]}`} aria-hidden="true" />{TRIP_STATUS[status]}</span>
);

export const MODE_LABEL: Record<RouteMode, string> = {
  shortest: 'Ngắn nhất', urgent: 'Khẩn cấp trước', smart: 'Thông minh (cân bằng)',
};
export const MODE_HINT: Record<RouteMode, string> = {
  shortest: 'Tổng quãng đường ngắn nhất qua các thùng đã chọn',
  urgent: 'Thùng đầy lâu nhất đi trước, rồi tới thùng sắp đầy; không tối ưu quãng đường',
  smart: 'Cân bằng giữa thùng khẩn cấp và quãng đường; có thể dài hơn tuyến ngắn nhất',
};
const OPTIMALITY: Record<PlanResponse['optimality'], string> = {
  EXACT: 'Thứ tự tối ưu theo ma trận quãng đường (tối đa 15 điểm).',
  HEURISTIC: 'Thứ tự tốt nhất tìm được, chưa chứng minh là tối ưu tuyệt đối (nhiều điểm).',
  NOT_OPTIMIZED: 'Thứ tự theo mức ưu tiên, không phải tuyến ngắn nhất.',
};
const REASON_LABEL = {
  NOT_AVAILABLE: 'Thùng đã ẩn, đã xoá hoặc không tồn tại', NO_COORDINATES: 'Chưa có toạ độ',
  UNREACHABLE: 'Không có đường tới được', FAR_FROM_ROAD: 'Quá xa đường đi',
} as const;

const avg = (m: ModeMetrics) => (m.avg_arrival_full_s === null ? '—' : fmtDuration(m.avg_arrival_full_s));
const max = (m: ModeMetrics) => (m.max_arrival_full_s === null ? '—' : fmtDuration(m.max_arrival_full_s));

// Kết quả tuyến: thứ tự, từng chặng, tổng quãng đường/thời gian, nhãn tối ưu, thùng không đi được, so sánh các chế độ
export function TripRouteSummary({ plan, name, startLabel, endLabel }: {
  plan: PlanResponse; name: (binId: number) => string; startLabel: string; endLabel: string;
}) {
  const rows = [startLabel, ...plan.order.map(name), endLabel];
  return (
    <div aria-live="polite">
      <p style={{ margin: '0 0 4px' }}>
        <b>{fmtDistance(plan.distance_m)}</b> · khoảng <b>{fmtDuration(plan.duration_s)}</b> ({plan.vehicle_label}) · {MODE_LABEL[plan.mode]}
      </p>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        <b>{plan.optimality === 'EXACT' ? 'Chính xác' : plan.optimality === 'HEURISTIC' ? 'Ước lượng' : 'Không tối ưu quãng đường'}</b>: {OPTIMALITY[plan.optimality]}
      </p>
      {plan.warnings.map((w, i) => <p key={i} className="muted" role="note">Lưu ý: {w}</p>)}
      <div className="table-box" style={{ maxHeight: 300 }}>
        <table>
          <thead><tr><th>Thứ tự</th><th>Điểm</th><th>Chặng tới đây</th></tr></thead>
          <tbody>
            {rows.map((label, i) => (
              <tr key={i}>
                <td>{i === 0 ? 'Đầu' : i === rows.length - 1 ? 'Cuối' : i}</td><td>{label}</td>
                <td>{i === 0 || !plan.legs[i - 1] ? '—' : `${fmtDistance(plan.legs[i - 1].distance_m)} · ${fmtDuration(plan.legs[i - 1].duration_s)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {plan.unreachable.length > 0 && (
        <div className="error" role="alert">
          <b>{plan.unreachable.length} thùng không đưa vào tuyến:</b>
          <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
            {plan.unreachable.map((u) => (
              <li key={u.bin_id}>{u.name ?? `Thùng #${u.bin_id}`}{u.code ? ` (${u.code})` : ''}: {REASON_LABEL[u.reason]}{u.message ? ` - ${u.message}` : ''}</li>
            ))}
          </ul>
        </div>
      )}
      {plan.compare && plan.compare.length > 0 && (
        <>
          <h3 style={{ margin: '12px 0 4px' }}>So sánh các chế độ</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Chế độ</th><th>Quãng đường</th><th>Thời gian</th><th>Tới thùng đầy (TB / lâu nhất)</th></tr></thead>
              <tbody>
                {plan.compare.map((m) => (
                  <tr key={m.mode}>
                    <td>{MODE_LABEL[m.mode]}{m.mode === plan.mode ? ' (đang chọn)' : ''}</td>
                    <td>{fmtDistance(m.distance_m)}</td><td>{fmtDuration(m.duration_s)}</td><td>{avg(m)} / {max(m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="muted">Thời gian chưa tính kẹt xe và lúc dừng đổ rác. Tuyến đường: <a href="https://project-osrm.org" target="_blank" rel="noreferrer">OSRM</a>, dữ liệu © OpenStreetMap (ODbL).</p>
    </div>
  );
}
