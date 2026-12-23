'use client';
import { type FormEvent, useState } from 'react';
import { api, type Area } from '@/lib/api';

// Khu vực: tạo mới, sửa tên/mô tả/mức thu phóng (giữ nguyên tâm đã có)
export function AdminAreas({ areas, onChanged }: { areas: Area[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<Area | null>(null);
  const [error, setError] = useState('');

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const form = e.currentTarget;
    const zoom = String(f.get('zoom') ?? '').trim();
    const json = {
      name: String(f.get('name') ?? '').trim(), description: String(f.get('description') ?? ''),
      center_lat: editing?.center_lat ?? null, center_lng: editing?.center_lng ?? null,
      ...(zoom ? { zoom: Number(zoom) } : editing ? { zoom: null } : {}),
    };
    setError('');
    try {
      if (editing) await api(`/areas/${editing.id}`, { method: 'PUT', json });
      else await api('/areas', { method: 'POST', json });
      setEditing(null);
      form.reset();
      onChanged();
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="card">
      <h2>Khu vực</h2>
      {error && <div className="error" role="alert">{error}</div>}
      <form className="form" onSubmit={save} key={editing?.id ?? 'new'}>
        <label>Tên khu vực<input name="name" required maxLength={100} defaultValue={editing?.name} /></label>
        <label>Mô tả<input name="description" maxLength={500} defaultValue={editing?.description} /></label>
        <label>Mức thu phóng (1-20, tuỳ chọn)<input name="zoom" type="number" min="1" max="20" defaultValue={editing?.zoom ?? ''} /></label>
        <div className="row">
          <button className="primary">{editing ? 'Lưu khu vực' : 'Thêm khu vực'}</button>
          {editing && <button type="button" onClick={() => setEditing(null)}>Huỷ</button>}
        </div>
      </form>
      <div className="table-box" style={{ marginTop: 12 }}>
        <table className="wide">
          <thead><tr><th>Khu vực</th><th>Mô tả</th><th>Số thùng</th><th></th></tr></thead>
          <tbody>
            {areas.map((a) => (
              <tr key={a.id}><td className="w-name">{a.name}</td><td className="w-addr">{a.description || '—'}</td><td className="num">{a.bin_count}</td>
                <td><div className="row actions"><button onClick={() => setEditing(a)}>Sửa</button></div></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
