'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BinMap, type MapPin } from '@/components/BinMap';
import { Shell } from '@/components/Shell';
import { TRIP_STATUS, TripRouteSummary } from '@/components/TripRouteSummary';
import { api, type Bin, fmtTime, getUser, type Place, type Trip, type TripStop, useLive } from '@/lib/api';

const STOP_STATUS: Record<TripStop['status'], string> = { PENDING: '◌ Chờ thu', DONE: '✓ Đã thu', SKIPPED: '⏭ Bỏ qua', INCIDENT: '⚠ Sự cố' };

export default function TripPage() {
  return <Shell><TripDetail /></Shell>;
}

function TripDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: trip, error, reload } = useLive<Trip>(`/trips/${id}`, 'trip_changed');
  const { data: bins } = useLive<Bin[]>('/bins?source=both');
  const [open, setOpen] = useState<{ stop: number; kind: 'skip' | 'incident' } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [picking, setPicking] = useState(false);
  const [from, setFrom] = useState<MapPin | null>(null);
  const user = typeof window === 'undefined' ? null : getUser();

  async function run(path: string, json?: unknown, ok = '') {
    setBusy(true); setMessage('');
    try {
      await api(`/trips/${id}${path}`, { method: 'POST', json: json ?? {} });
      setMessage(ok); setOpen(null); setReason('');
      reload();
    } catch (e) { setMessage((e as Error).message); }
    setBusy(false);
  }
  async function recompute(p: { lat: number; lng: number }) {
    await run('/recompute', { from: { lat: p.lat, lng: p.lng } }, 'Đã tính lại tuyến cho các điểm còn lại.');
    setPicking(false); setFrom(null);
  }
  function recomputeHere() {
    if (!navigator.geolocation) return setMessage('Trình duyệt không hỗ trợ định vị');
    navigator.geolocation.getCurrentPosition((p) => recompute({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setMessage('Không lấy được vị trí. Hãy cho phép định vị (cần HTTPS) hoặc chọn trên bản đồ.'), { enableHighAccuracy: true, timeout: 10_000 });
  }

  if (!trip) return <>{error ? <div className="error" role="alert">{error}</div> : <p className="muted">Đang tải…</p>}<Link href="/trips">‹ Các chuyến</Link></>;

  const canAct = !!user && (user.role === 'ADMIN' || user.id === trip.assigned_to);
  const live = trip.status === 'IN_PROGRESS';
  const done = trip.stops.filter((s) => s.status !== 'PENDING').length;
  const pending = trip.stops.length - done;
  const stopIds = new Set(trip.stops.map((s) => s.bin_id));
  const tripBins = (bins ?? []).filter((b) => stopIds.has(b.id));
  const place = (p: Trip['start']): Place => ({ lat: p.lat, lng: p.lng, label: p.label });
  const name = (binId: number) => trip.stops.find((s) => s.bin_id === binId)?.bin_name ?? `Thùng #${binId}`;

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Chuyến thu gom #{trip.id}</h1>
        <Link href="/trips">‹ Các chuyến</Link>
      </div>
      <div className="card">
        <p style={{ margin: 0 }}><b>{TRIP_STATUS[trip.status]}</b> · {done} / {trip.stops.length} điểm đã xử lý · người thực hiện: {trip.assigned_name ?? 'chưa giao'}</p>
        <progress value={done} max={Math.max(trip.stops.length, 1)} aria-label="Tiến độ chuyến" style={{ width: '100%' }} />
        <p className="muted">Tạo lúc {fmtTime(trip.created_at)}{trip.started_at && ` · bắt đầu ${fmtTime(trip.started_at)}`}{trip.completed_at && ` · xong ${fmtTime(trip.completed_at)}`}</p>
        {message && <div className="error" role="alert" aria-live="polite">{message}</div>}
        {canAct && trip.status === 'PLANNED' && <button className="primary" disabled={busy} style={{ minHeight: 44 }} onClick={() => run('/start', undefined, 'Đã bắt đầu chuyến.')}>Bắt đầu chuyến</button>}
        {canAct && (trip.status === 'PLANNED' || live) && <> <button className="danger" disabled={busy} style={{ minHeight: 44 }} onClick={() => confirm('Huỷ chuyến này?') && run('/cancel', undefined, 'Đã huỷ chuyến.')}>Huỷ chuyến</button></>}
      </div>

      <div className="card">
        <BinMap bins={tripBins} height="clamp(320px, 55vh, 620px)" route={trip.plan} start={place(trip.start)} end={place(trip.end)}
          pin={from} pickMode={picking} onPick={picking ? (p) => setFrom(p) : undefined} />
        {live && canAct && pending > 0 && (
          <div className="row" style={{ marginTop: 10 }}>
            <button disabled={busy} style={{ minHeight: 44 }} onClick={recomputeHere}>Tính lại từ vị trí hiện tại</button>
            <button style={{ minHeight: 44 }} aria-pressed={picking} onClick={() => { setPicking(!picking); setFrom(null); }}>{picking ? 'Bấm vào bản đồ… (huỷ)' : 'Tính lại từ điểm chọn trên bản đồ'}</button>
            {from && <button className="primary" disabled={busy} style={{ minHeight: 44 }} onClick={() => recompute(from)}>Tính lại từ ghim</button>}
            <span className="muted">Các điểm đã xử lý được giữ nguyên, chỉ sắp lại {pending} điểm còn lại.</span>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Các điểm dừng</h2>
        {live && canAct && <p className="muted">Có thể quét mã QR trên thùng bằng camera điện thoại để mở nút "Xác nhận điểm này", hoặc xác nhận trực tiếp ở đây.</p>}
        <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {trip.stops.map((s) => (
            <li key={s.id} style={{ padding: '10px 0', borderBottom: '1px solid #edf0f2' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span><b>{s.seq}.</b> <Link href={`/bins/${s.bin_id}`}>{s.bin_name}</Link> <span className="muted">({s.bin_code})</span></span>
                <span>{STOP_STATUS[s.status]}</span>
              </div>
              {s.reason && <div className="muted">Lý do: {s.reason}</div>}
              {s.done_at && <div className="muted">Lúc {fmtTime(s.done_at)}</div>}
              {live && canAct && s.status === 'PENDING' && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="primary" disabled={busy} style={{ minHeight: 44 }} onClick={() => run(`/stops/${s.id}/complete`, { method: 'MANUAL' }, `Đã xác nhận thu gom ${s.bin_name}.`)}>Xác nhận đã thu</button>
                  <button disabled={busy} style={{ minHeight: 44 }} onClick={() => { setOpen({ stop: s.id, kind: 'skip' }); setReason(''); }}>Bỏ qua</button>
                  <button disabled={busy} style={{ minHeight: 44 }} onClick={() => { setOpen({ stop: s.id, kind: 'incident' }); setReason(''); }}>Báo sự cố</button>
                </div>
              )}
              {open?.stop === s.id && (
                <form className="row" style={{ marginTop: 6 }} onSubmit={(e) => { e.preventDefault(); run(`/stops/${s.id}/${open.kind}`, { reason: reason.trim() }, open.kind === 'skip' ? 'Đã bỏ qua điểm này.' : 'Đã ghi nhận sự cố.'); }}>
                  <label style={{ flex: 1, minWidth: 220 }}>{open.kind === 'skip' ? 'Lý do bỏ qua (bắt buộc)' : 'Mô tả sự cố (bắt buộc)'}
                    <input value={reason} maxLength={300} autoFocus onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <button type="submit" className="primary" disabled={busy || !reason.trim()} style={{ minHeight: 44 }}>Gửi</button>
                  <button type="button" onClick={() => setOpen(null)} style={{ minHeight: 44 }}>Huỷ</button>
                </form>
              )}
            </li>
          ))}
        </ol>
      </div>

      {trip.plan && (
        <div className="card">
          <h2>Tuyến {pending < trip.stops.length ? 'còn lại' : 'dự kiến'}</h2>
          <TripRouteSummary plan={trip.plan} name={name} startLabel={trip.start.label} endLabel={trip.end.label} />
        </div>
      )}
    </>
  );
}
