'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { IncidentForm } from '@/components/IncidentForm';
import { ProfileMap } from '@/components/ProfileMap';
import { ProfilePhoto } from '@/components/ProfilePhoto';
import { Shell, StateBadge } from '@/components/Shell';
import { api, getUser, type LookupBin, type Role, type Trip } from '@/lib/api';

export default function Page() {
  return <Shell><Resolver /></Shell>;
}

// Chuyến đang chạy của người dùng có điểm dừng chờ thu ở thùng này (nếu có)
async function pendingStop(binId: number) {
  try {
    const trips = await api<Trip[]>('/trips?status=IN_PROGRESS&mine=1');
    for (const t of trips) {
      const full = t.stops ? t : await api<Trip>(`/trips/${t.id}`);
      const stop = full.stops.find((s) => s.bin_id === binId && s.status === 'PENDING');
      if (stop) return { trip: full, stopId: stop.id };
    }
  } catch { /* không có chuyến hoặc API chưa sẵn sàng: bỏ qua, mở hồ sơ bình thường */ }
  return null;
}

// Mã thùng bất biến nên liên kết vẫn đúng sau khi đổi tên. Tra theo mã rồi hiển thị theo quyền; liên kết không cấp quyền xác nhận.
function Resolver() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [bin, setBin] = useState<LookupBin | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [stop, setStop] = useState<{ trip: Trip; stopId: number } | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const r = getUser()?.role ?? null;
    setRole(r);
    api<LookupBin>(`/lookup/bins/by-code/${encodeURIComponent(code)}`)
      .then(async (b) => {
        if (r === 'STUDENT') return setBin(b);
        const s = await pendingStop(b.id);
        if (s) { setBin(b); setStop(s); } else router.replace(`/bins/${b.id}`);
      })
      .catch((e: Error) => setError(e.message));
  }, [code, router]);

  async function confirm() {
    if (!bin || !stop) return;
    try {
      await api(`/trips/${stop.trip.id}/stops/${stop.stopId}/complete`, { method: 'POST', json: { method: 'QR' } });
      router.replace(`/trips/${stop.trip.id}`);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  if (error) return <div className="error">{error === 'Lỗi 404' ? 'Không tìm thấy thùng này hoặc bạn không có quyền xem.' : error}</div>;
  if (!bin || !role) return <p className="muted">Đang mở hồ sơ thùng…</p>;
  return (
    <>
      <h1>{bin.name} <span className="muted">({bin.code})</span> <StateBadge state={bin.state} /></h1>
      {stop && (
        <div className="card">
          <p>Thùng này nằm trong chuyến thu gom #{stop.trip.id} của bạn và chưa được xác nhận.</p>
          <div className="row">
            <button className="primary" onClick={confirm}>Xác nhận điểm này</button>
            <Link href={`/bins/${bin.id}`}>Mở hồ sơ thùng</Link>
            {message && <span className="error" role="alert">{message}</span>}
          </div>
        </div>
      )}
      <div className="card">
        <h2>Thông tin thùng</h2>
        <ProfilePhoto binId={bin.id} hasPhoto={bin.has_photo} alt={`Ảnh thùng ${bin.name}`} path={`/lookup/bins/by-code/${encodeURIComponent(bin.code)}/photo`} />
        <dl style={{ marginTop: 12 }}>
          <dt>Địa chỉ</dt><dd>{bin.address ?? '—'}</dd>
          <dt>Ghi chú vị trí</dt><dd>{bin.location_note ?? '—'}</dd>
          <dt>Khu vực</dt><dd>{bin.area_name ?? '—'}</dd>
          <dt>Mức đầy</dt><dd>{bin.fill_pct === null ? 'Chưa có số đo' : `${Math.round(bin.fill_pct)}%`}</dd>
        </dl>
      </div>
      <div className="card">
        <h2>Vị trí</h2>
        <ProfileMap bin={bin} />
      </div>
      {role === 'STUDENT' && (
        <div className="card">
          <h2>Báo sự cố</h2>
          <IncidentForm binId={bin.id} binName={bin.name} />
        </div>
      )}
    </>
  );
}
