'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Shell } from '@/components/Shell';
import { MODE_LABEL, TRIP_STATUS } from '@/components/TripRouteSummary';
import { fmtDistance, fmtDuration, fmtTime, type Trip, useLive } from '@/lib/api';

export default function TripsPage() {
  return <Shell><Trips /></Shell>;
}

function Trips() {
  const [status, setStatus] = useState('');
  const [mine, setMine] = useState(false);
  const { data, error } = useLive<Trip[] | { items: Trip[] }>(`/trips?${mine ? 'mine=1&' : ''}${status ? `status=${status}` : ''}`, 'trip_changed');
  const trips = data ? (Array.isArray(data) ? data : data.items) : [];
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Chuyến thu gom</h1>
        <Link href="/collector">Lập chuyến mới</Link>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <label>Trạng thái{' '}
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Tất cả</option>
              {(Object.keys(TRIP_STATUS) as Trip['status'][]).map((s) => <option key={s} value={s}>{TRIP_STATUS[s]}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={mine} onChange={(e) => setMine(e.target.checked)} /> Chỉ chuyến của tôi
          </label>
        </div>
        <div className="scroll">
          <table>
            <thead><tr><th>Chuyến</th><th>Trạng thái</th><th>Tiến độ</th><th>Tuyến</th><th>Người thực hiện</th><th>Tạo lúc</th></tr></thead>
            <tbody>
              {trips.map((t) => {
                const done = t.stops.filter((s) => s.status !== 'PENDING').length;
                return (
                  <tr key={t.id}>
                    <td><Link href={`/trips/${t.id}`}>Chuyến #{t.id}</Link><div className="muted">{MODE_LABEL[t.mode]}</div></td>
                    <td>{TRIP_STATUS[t.status]}</td>
                    <td>{done} / {t.stops.length} điểm</td>
                    <td className="muted">{t.plan ? `${fmtDistance(t.plan.distance_m)} · ${fmtDuration(t.plan.duration_s)}` : '—'}</td>
                    <td>{t.assigned_name ?? 'Chưa giao'}</td>
                    <td className="muted">{fmtTime(t.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && !trips.length && <p className="muted">Chưa có chuyến nào.</p>}
      </div>
    </>
  );
}
