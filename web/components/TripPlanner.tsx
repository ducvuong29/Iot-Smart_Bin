'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Bin, type Depot, getUser, logout, type Place, type PlanError, type PlanRequest, type PlanResponse, type RouteMode,
  type Trip, type User, type Vehicle, type VehicleInfo, useLive,
} from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { MODE_HINT, MODE_LABEL, TripRouteSummary } from './TripRouteSummary';

export type TripMapState = {
  route: PlanResponse | null; start: Place | null; end: Place | null;
  pickMode: boolean; onPick?: (p: { lat: number; lng: number }) => void;
};
type Capabilities = { vehicles: VehicleInfo[]; modes: RouteMode[]; max_stops: number; exact_stops: number };
type Failure = { message: string; retryable: boolean; chunks: number[][] | null };

const MODES: RouteMode[] = ['shortest', 'urgent', 'smart'];

// Gọi API nhưng giữ nguyên thân lỗi (code, retryable, suggested_chunks) mà api() bỏ đi
async function post<T>(path: string, json: unknown): Promise<{ ok: true; data: T } | { ok: false; err: Partial<PlanError> & { error: string } }> {
  try {
    const res = await fetch('/api' + path, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('token') ?? ''}` }, body: JSON.stringify(json),
    });
    if (res.status === 401) logout();
    const body = await res.json().catch(() => null);
    return res.ok ? { ok: true, data: body as T } : { ok: false, err: { error: body?.error ?? `Lỗi ${res.status}`, ...body } };
  } catch {
    return { ok: false, err: { error: 'Không kết nối được máy chủ', retryable: true } };
  }
}

const here = (): Promise<{ lat: number; lng: number }> => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('Trình duyệt không hỗ trợ định vị'));
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    () => reject(new Error('Không lấy được vị trí. Hãy cho phép định vị (cần HTTPS) hoặc chọn trên bản đồ')), { enableHighAccuracy: true, timeout: 10_000 });
});

// Lập tuyến cho các thùng đã chọn: điểm đầu/cuối, chế độ, phương tiện; xem tuyến rồi giao chuyến
export function TripPlanner({ selected, onSelectionChange, onMapChange }: {
  selected: number[]; onSelectionChange: (ids: number[]) => void; onMapChange: (m: TripMapState) => void;
}) {
  const router = useRouter();
  const { query } = useFilters();
  const { data: caps } = useLive<Capabilities>('/route/capabilities');
  const { data: depots } = useLive<Depot[]>('/depots');
  const { data: bins } = useLive<Bin[]>(`/bins?${query}`);
  const [user, setUser] = useState<User | null>(null);
  const { data: users } = useLive<{ id: number; name: string; role: string }[]>(user?.role === 'ADMIN' ? '/users' : null);
  const [mode, setMode] = useState<RouteMode>('shortest');
  const [vehicle, setVehicle] = useState<Vehicle | ''>('');
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [depotId, setDepotId] = useState('');
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [assignee, setAssignee] = useState('');
  const names = useRef(new Map<number, string>());
  const job = useRef(0); // bỏ kết quả cũ khi người dùng đã đổi điều kiện
  useEffect(() => setUser(getUser()), []);
  bins?.forEach((b) => names.current.set(b.id, b.name));

  const vehicles = caps?.vehicles ?? [];
  const chosen = vehicles.find((v) => v.id === vehicle);
  useEffect(() => { // mặc định: ô tô nếu dùng được, nếu không thì phương tiện dùng được đầu tiên; bỏ chọn phương tiện vừa bị khoá
    if (vehicles.length && !vehicles.find((v) => v.id === vehicle && v.available)) {
      setVehicle((vehicles.find((v) => v.id === 'car' && v.available) ?? vehicles.find((v) => v.available))?.id ?? '');
    }
  }, [vehicles, vehicle]);

  const key = `${selected.join(',')}|${mode}|${vehicle}|${start?.lat},${start?.lng}|${end?.lat},${end?.lng}`;
  useEffect(() => { job.current++; setPlan(null); setFailure(null); setBusy(false); }, [key]);

  const place = useCallback((which: 'start' | 'end', p: Place | null) => {
    (which === 'start' ? setStart : setEnd)(p);
    if (which === 'end') setDepotId('');
    setPicking(null);
  }, []);
  const onPick = useCallback((p: { lat: number; lng: number }) => {
    if (picking) place(picking, { ...p, label: `Điểm trên bản đồ (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})` });
  }, [picking, place]);
  useEffect(() => {
    onMapChange({ route: plan, start, end, pickMode: picking !== null, onPick: picking ? onPick : undefined });
  }, [plan, start, end, picking, onPick]); // eslint-disable-line react-hooks/exhaustive-deps

  async function useMyLocation() {
    setNotice('');
    try {
      const p = await here();
      place('start', { ...p, label: 'Vị trí của tôi' });
    } catch (e) { setNotice((e as Error).message); }
  }
  function pickDepot(id: string) {
    setDepotId(id);
    const d = depots?.find((x) => String(x.id) === id);
    if (d) { setEnd({ lat: d.lat, lng: d.lng, label: d.name }); setPicking(null); }
    else setEnd(null);
  }

  const request = (): PlanRequest | null => start && end && vehicle
    ? { start: { lat: start.lat, lng: start.lng }, end: { lat: end.lat, lng: end.lng }, bin_ids: selected, mode, vehicle, compare: true } : null;

  async function compute() {
    const body = request();
    if (!body) return;
    const id = ++job.current;
    setBusy(true); setFailure(null); setPlan(null); setNotice('');
    const r = await post<PlanResponse>('/route', body);
    if (id !== job.current) return;
    setBusy(false);
    if (r.ok) setPlan(r.data);
    else setFailure({
      message: r.err.code === 'TOO_MANY_STOPS' ? `Đã chọn quá ${r.err.max_stops ?? 98} thùng cho một tuyến.` : r.err.error,
      retryable: r.err.retryable === true, chunks: r.err.code === 'TOO_MANY_STOPS' ? r.err.suggested_chunks ?? null : null,
    });
  }
  async function assign() {
    const body = request();
    if (!body || !plan) return;
    setBusy(true); setNotice('');
    const r = await post<Trip>('/trips', {
      ...body, depot_id: depotId ? Number(depotId) : undefined, start_label: start!.label, end_label: end!.label,
      assigned_to: user?.role === 'ADMIN' ? (assignee ? Number(assignee) : undefined) : user?.id,
    });
    setBusy(false);
    if (r.ok) router.push(`/trips/${r.data.id}`);
    else setNotice(r.err.error);
  }

  const name = (id: number) => names.current.get(id) ?? `Thùng #${id}`;
  const placeBtns = (which: 'start' | 'end') => (
    <button type="button" aria-pressed={picking === which} onClick={() => setPicking(picking === which ? null : which)}>
      {picking === which ? 'Bấm vào bản đồ… (huỷ)' : 'Chọn trên bản đồ'}
    </button>
  );
  const ready = !!start && !!end && !!vehicle && selected.length > 0;

  return (
    <div className="card">
      <h2>Lập tuyến thu gom</h2>
      <p className="muted">Đã chọn <b>{selected.length}</b> thùng (tối đa {caps?.max_stops ?? 98}). Chọn thùng trong danh sách hoặc trên bản đồ.
        {selected.length > 0 && <> <button type="button" className="link" onClick={() => onSelectionChange([])}>Bỏ chọn tất cả</button></>}</p>

      <div className="form" style={{ alignItems: 'start' }}>
        <div>
          <b>Điểm bắt đầu</b>
          <div className="row" style={{ margin: '6px 0' }}>
            <button type="button" onClick={useMyLocation}>Dùng vị trí hiện tại</button>
            {placeBtns('start')}
          </div>
          <div className="muted">{start ? start.label : 'Chưa chọn'}</div>
        </div>
        <div>
          <b>Điểm kết thúc</b>
          <label style={{ margin: '6px 0' }}>Điểm tập kết
            <select value={depotId} onChange={(e) => pickDepot(e.target.value)}>
              <option value="">— chọn điểm tập kết —</option>
              {depots?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <div className="row">{placeBtns('end')}</div>
          <div className="muted">{end ? end.label : 'Chưa chọn'}</div>
        </div>
      </div>

      <fieldset style={{ margin: '12px 0', border: 0, padding: 0 }}>
        <legend><b>Chế độ</b></legend>
        {MODES.map((m) => (
          <label key={m} style={{ display: 'flex', gap: 8, alignItems: 'start', padding: '4px 0' }}>
            <input type="radio" name="mode" style={{ width: 'auto', marginTop: 3 }} checked={mode === m} onChange={() => setMode(m)} />
            <span><b>{MODE_LABEL[m]}</b><br /><span className="muted">{MODE_HINT[m]}</span></span>
          </label>
        ))}
      </fieldset>

      <fieldset style={{ margin: '12px 0', border: 0, padding: 0 }}>
        <legend><b>Phương tiện</b></legend>
        {vehicles.map((v) => (
          <label key={v.id} style={{ display: 'flex', gap: 8, alignItems: 'start', padding: '4px 0', opacity: v.available ? 1 : 0.6 }}>
            <input type="radio" name="vehicle" style={{ width: 'auto', marginTop: 3 }} disabled={!v.available}
              checked={vehicle === v.id} onChange={() => setVehicle(v.id)} />
            <span>{v.label}{!v.available && <><br /><span className="muted">{v.reason ?? 'Chưa có dịch vụ chỉ đường cho phương tiện này.'}</span></>}</span>
          </label>
        ))}
        {!caps && <span className="muted">Đang tải phương tiện…</span>}
        {chosen && !chosen.available && <p className="error">Phương tiện đã chọn không dùng được.</p>}
      </fieldset>

      <div className="row">
        <button className="primary" disabled={!ready || busy} onClick={compute} style={{ minHeight: 44 }}>{busy ? 'Đang tính…' : 'Tính tuyến'}</button>
        {!ready && <span className="muted">Cần chọn thùng, điểm bắt đầu, điểm kết thúc và phương tiện.</span>}
      </div>

      {notice && <div className="error" role="alert">{notice}</div>}
      {failure && (
        <div className="error" role="alert">
          {failure.message} Danh sách thùng đã chọn được giữ nguyên.
          {failure.retryable && <> <button type="button" onClick={compute} disabled={busy}>Thử lại</button></>}
          {failure.chunks && (
            <div style={{ marginTop: 6 }}>
              <p style={{ margin: '4px 0' }}>Gợi ý chia thành {failure.chunks.length} chuyến, mỗi chuyến tối đa {caps?.max_stops ?? 98} thùng:</p>
              <div className="row">
                {failure.chunks.map((c, i) => (
                  <button key={i} type="button" onClick={() => onSelectionChange(c)}>Chọn nhóm {i + 1} ({c.length} thùng)</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {plan && start && end && (
        <div style={{ marginTop: 12 }}>
          <TripRouteSummary plan={plan} name={name} startLabel={start.label} endLabel={end.label} />
          <div className="row" style={{ marginTop: 10 }}>
            {user?.role === 'ADMIN' && (
              <label>Giao cho
                <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">— chưa giao —</option>
                  {users?.filter((u) => u.role === 'COLLECTOR').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            )}
            <button className="primary" disabled={busy || plan.order.length === 0} onClick={assign} style={{ minHeight: 44 }}>
              {user?.role === 'ADMIN' ? 'Giao chuyến' : 'Tạo chuyến cho tôi'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
