'use client';
import { type Alert, ALERT_LABEL, fmtTime, type Incident, type IncidentStatus, type IncidentType, useLive } from '@/lib/api';

const TYPE: Record<IncidentType, string> = {
  FULL: 'Thùng đầy', DAMAGED: 'Hư hỏng', LID_BROKEN: 'Hỏng nắp', ODOR: 'Có mùi', OVERFLOW: 'Rác tràn', OTHER: 'Khác',
};
const STATUS: Record<IncidentStatus, string> = {
  NEW: 'Mới', ACKNOWLEDGED: 'Đã tiếp nhận', IN_PROGRESS: 'Đang xử lý', DONE: 'Hoàn thành',
};

// Cảnh báo cảm biến đang mở và phản ánh chưa hoàn thành của một thùng (chỉ quản trị/nhân viên)
export function ProfileActivity({ binId }: { binId: number }) {
  const { data: alerts } = useLive<Alert[]>('/alerts');
  const { data: incidents } = useLive<Incident[]>(`/incidents?bin=${binId}`, 'incident_changed');
  const mine = (alerts ?? []).filter((a) => a.bin_id === binId);
  const open = (incidents ?? []).filter((i) => i.status !== 'DONE');
  return (
    <div className="card">
      <h2>Cảnh báo và phản ánh</h2>
      <h3>Cảnh báo cảm biến đang mở</h3>
      {!mine.length && <p className="muted">Không có.</p>}
      <ul>{mine.map((a) => <li key={a.id}>{ALERT_LABEL[a.type] ?? a.type} · {fmtTime(a.created_at)}{a.detail ? ` · ${a.detail}` : ''}</li>)}</ul>
      <h3>Phản ánh chưa hoàn thành</h3>
      {!open.length && <p className="muted">Không có.</p>}
      <ul>
        {open.map((i) => (
          <li key={i.id}>{TYPE[i.type]} · {STATUS[i.status]} · {fmtTime(i.created_at)}{i.description ? ` · ${i.description}` : ''}</li>
        ))}
      </ul>
    </div>
  );
}
