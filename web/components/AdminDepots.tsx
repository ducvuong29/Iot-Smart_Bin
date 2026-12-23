'use client';
import { type FormEvent, useState } from 'react';
import { api, type Depot, useLive } from '@/lib/api';
import { BinMap, type ViewRequest } from '@/components/BinMap';

// Điểm tập kết của chuyến thu gom (khác điểm giao rác của nhiệm vụ sinh viên): thêm, sửa, ngừng dùng/dùng lại; chọn vị trí trên bản đồ
export function AdminDepots() {
  const { data, reload } = useLive<Depot[]>('/depots?all=1');
  const [editing, setEditing] = useState<Depot | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<ViewRequest | undefined>();
  const point = pos ?? (editing ? { lat: editing.lat, lng: editing.lng } : null);

  function pick(d: Depot | null) {
    setEditing(d); setPos(null); setError('');
    // Sửa điểm có sẵn: căn bản đồ vào ghim, kể cả ngoài khuôn viên Bách khoa
    if (d) setView({ kind: 'bounds', nonce: Date.now(), bounds: [[d.lat - 0.003, d.lng - 0.003], [d.lat + 0.003, d.lng + 0.003]] });
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!point) return setError('Chọn vị trí điểm tập kết trên bản đồ');
    const form = e.currentTarget;
    const f = new FormData(form);
    const json = { name: String(f.get('name') ?? '').trim(), address: String(f.get('address') ?? '').trim() || null, lat: point.lat, lng: point.lng };
    setError('');
    try {
      if (editing) await api(`/depots/${editing.id}`, { method: 'PUT', json: { ...json, active: editing.active } });
      else await api('/depots', { method: 'POST', json });
      if (!editing) form.reset(); // ô nhập không điều khiển: xoá chữ cũ để không bấm thêm trùng
      pick(null);
      reload();
    } catch (err) { setError((err as Error).message); }
  }

  async function setActive(d: Depot, active: boolean) {
    setError('');
    try {
      if (active) await api(`/depots/${d.id}`, { method: 'PUT', json: { name: d.name, address: d.address, lat: d.lat, lng: d.lng, active: true } });
      else await api(`/depots/${d.id}`, { method: 'DELETE' });
      reload();
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="card">
      <h2>Điểm tập kết</h2>
      <p className="muted">Nơi các chuyến thu gom kết thúc, khác với điểm đổ rác của nhiệm vụ sinh viên</p>
      {error && <div className="error" role="alert">{error}</div>}
      <form className="form" onSubmit={save} key={editing?.id ?? 'new'}>
        <label>Tên điểm tập kết<input name="name" required maxLength={100} defaultValue={editing?.name} /></label>
        <label>Địa chỉ (tuỳ chọn)<input name="address" maxLength={200} defaultValue={editing?.address ?? ''} /></label>
        <div className="muted" role="status">{point ? `Vị trí: ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : 'Chưa chọn vị trí, bấm vào bản đồ để đặt'}</div>
        <div className="row">
          <button className="primary">{editing ? 'Lưu điểm tập kết' : 'Thêm điểm tập kết'}</button>
          {editing && <button type="button" onClick={() => pick(null)}>Huỷ</button>}
        </div>
      </form>
      <BinMap bins={[]} height={280} pin={point} pickMode onPick={(p) => setPos(p)} viewRequest={view} />
      <div className="table-box" style={{ marginTop: 12 }}>
        <table className="wide">
          <thead><tr><th>Tên</th><th>Địa chỉ</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>
            {(data ?? []).map((d) => (
              <tr key={d.id}>
                <td className="w-name">{d.name}</td><td className="w-addr">{d.address || '—'}</td><td className="nowrap">{d.active ? 'Đang dùng' : 'Đã ngừng dùng'}</td>
                <td><div className="row actions">
                  <button type="button" onClick={() => pick(d)}>Sửa</button>
                  {d.active ? <button type="button" onClick={() => confirm(`Ngừng dùng ${d.name}?`) && setActive(d, false)}>Ngừng dùng</button>
                    : <button type="button" onClick={() => setActive(d, true)}>Dùng lại</button>}
                </div></td>
              </tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={4} className="muted">Chưa có điểm tập kết</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
