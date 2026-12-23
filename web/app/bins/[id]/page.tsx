'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FillChart } from '@/components/FillChart';
import { ForecastCard } from '@/components/ForecastCard';
import { IncidentForm } from '@/components/IncidentForm';
import { ProfileActivity } from '@/components/ProfileActivity';
import { ProfileConfig } from '@/components/ProfileConfig';
import { ProfileMap } from '@/components/ProfileMap';
import { ProfilePhoto } from '@/components/ProfilePhoto';
import { QrCode } from '@/components/QrCode';
import { FillBar, PendingBadge, Shell, SourceBadge, StateBadge } from '@/components/Shell';
import { api, type Bin, type CollectionRow, fmtAgo, fmtFill, fmtTime, getUser, METHOD_LABEL, type Role, useLive } from '@/lib/api';

type History = {
  points: { measured_at: string; fill_pct: number | null; quality: string; lid_open: boolean }[];
  collections: CollectionRow[];
};

const RANGES = [{ hours: 6, label: '6 giờ' }, { hours: 24, label: '24 giờ' }, { hours: 168, label: '7 ngày' }];

export default function BinPage() {
  return <Shell><BinDetail /></Shell>;
}

function BinDetail() {
  const { id } = useParams<{ id: string }>();
  const [hours, setHours] = useState(24);
  const [role, setRole] = useState<Role | null>(null);
  const { data: bin, error, reload } = useLive<Bin>(`/bins/${id}`);
  const { data: history } = useLive<History>(`/bins/${id}/history?hours=${hours}`);
  const [message, setMessage] = useState('');
  useEffect(() => setRole(getUser()?.role ?? null), []);

  async function collect() {
    try {
      const r = await api<{ created: boolean }>(`/bins/${id}/collections`, { method: 'POST' });
      setMessage(r.created ? 'Đã ghi nhận thu gom.' : 'Lần thu gom này đã được ghi nhận trước đó.');
      reload();
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  if (error) return <div className="error">{error}</div>;
  if (!bin || !role) return <p className="muted">Đang tải…</p>;
  const connection = bin.connection === 'ONLINE' ? 'trực tuyến' : bin.connection === 'OFFLINE' ? 'mất kết nối' : 'chưa kết nối';
  return (
    <>
      <h1>{bin.name} <span className="muted">({bin.code})</span> <StateBadge state={bin.state} /> <SourceBadge source={bin.source} /></h1>
      <div className="grid">
        <div className="card">
          <ProfilePhoto binId={bin.id} hasPhoto={bin.has_photo} alt={`Ảnh thùng ${bin.name}`} />
          <dl style={{ marginTop: 12 }}>
            <dt>Địa chỉ</dt><dd>{bin.address ?? '—'}</dd>
            <dt>Ghi chú vị trí</dt><dd>{bin.location_note ?? '—'}</dd>
            <dt>Khu vực</dt><dd>{bin.area_name ?? '—'}</dd>
            <dt>Mức đầy hiện tại</dt>
            <dd>
              <FillBar fill={bin.fill_pct} warn={bin.warn_pct} full={bin.full_pct} />
              {bin.awaiting_reading && <span className="muted">{fmtFill(bin)}</span>}
            </dd>
            <dt>Lần liên lạc cuối</dt><dd>{fmtAgo(bin.last_seen)} ({connection})</dd>
            <dt>Thu gom gần nhất</dt><dd>{fmtTime(bin.last_collected_at)}</dd>
          </dl>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" onClick={collect}>Xác nhận đã thu gom</button>
            {message && <span className="muted" role="status">{message}</span>}
          </div>
        </div>
        <div className="card">
          <h2>Vị trí</h2>
          <ProfileMap bin={bin} />
          {bin.lat !== null && (
            <p className="muted">
              {bin.lat}, {bin.lng} · <a href={`https://www.google.com/maps?q=${bin.lat},${bin.lng}`} target="_blank" rel="noreferrer">Mở trong Google Maps</a>
            </p>
          )}
        </div>
        <div className="card">
          <h2>Dự báo đầy</h2>
          <ForecastCard forecast={bin.forecast} fullPct={bin.full_pct} />
        </div>
        <div className="card">
          <h2>Mã QR</h2>
          <QrCode code={bin.code} name={bin.name} />
        </div>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Lịch sử mức đầy</h2>
          <div className="segmented" role="group" aria-label="Khoảng thời gian">
            {RANGES.map((r) => (
              <button key={r.hours} type="button" aria-pressed={hours === r.hours} onClick={() => setHours(r.hours)}>{r.label}</button>
            ))}
          </div>
        </div>
        {history && <FillChart points={history.points} collections={history.collections} warn={bin.warn_pct} full={bin.full_pct} hours={hours} />}
        <p className="muted">Nét đứt vàng/đỏ: ngưỡng sắp đầy/đầy. Vạch xanh dương: lần thu gom. Chấm cam: mẫu nghi ngờ.</p>
      </div>
      <div className="card">
        <h2>Các lần thu gom</h2>
        {!history?.collections.length && <p className="muted">Chưa có trong khoảng thời gian này.</p>}
        <table>
          <tbody>
            {[...(history?.collections ?? [])].reverse().map((c) => (
              <tr key={c.id}><td>{fmtTime(c.collected_at)}</td><td>{(c.methods?.length ? c.methods : [c.method]).map((m) => METHOD_LABEL[m] ?? m).join(', ')}</td>
                <td>{c.fill_before === null ? '—' : `${Math.round(c.fill_before)}%`} → {c.verification === 'PENDING' ? <PendingBadge kind="verify" /> : c.fill_after === null ? '—' : `${Math.round(c.fill_after)}%`}</td>
                <td>{c.actor_name ?? ''}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <ProfileActivity binId={bin.id} />
      <ProfileConfig bin={bin} role={role} />
      <details className="card">
        <summary>Báo sự cố</summary>
        <IncidentForm binId={bin.id} binName={bin.name} />
      </details>
    </>
  );
}
