'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type Area, type Bin, logout, type LocationWarning } from '@/lib/api';
import { readPhoto } from '@/lib/photos';
import { LocationPicker, type LocationValue, validLat, validLng } from '@/components/LocationPicker';
import { FileInput } from '@/components/FileInput';

// Cấu hình thiết bị mặc định khi tạo thùng mới (chỉnh sau ở nhóm "Cấu hình thiết bị")
const DEVICE_DEFAULTS = {
  height_cm: 50, full_dist_cm: 2, warn_pct: 30, full_pct: 80, period_s: 60, sample_s: 10,
  change_pct: 5, jump_pct: 30, confirm_pct: 5, tolerance_cm: 5, drop_pct: 30,
};

const NEW_AREA = 'new';

const initial = (b: Bin | null): LocationValue => ({
  lat: b?.lat ?? null, lng: b?.lng ?? null, address: b?.address ?? '', location_note: b?.location_note ?? '',
  location_source: b?.location_source ?? null, location_accuracy_m: b?.location_accuracy_m ?? null, confirmed: false,
});

// PATCH quản lý và POST tạo thùng cần đọc thân 409 (cảnh báo), nên không dùng api() vốn chỉ giữ chuỗi lỗi
async function sendJson(method: 'PATCH' | 'POST', path: string, json: unknown) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
    body: JSON.stringify(json),
  });
  if (res.status === 401) logout();
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}
const patchManagement = (id: number, json: unknown) => sendJson('PATCH', `/bins/${id}/management`, json);

// Form thông tin quản lý của thùng: tên, khu vực, địa chỉ, vị trí, ảnh. Không đụng cấu hình thiết bị/MQTT.
// Sửa vị trí giữ nguyên mã thùng (liên kết thiết bị) và nguồn thùng.
export function AdminBinForm({ bin, areas, onSaved, onCancel }: { bin: Bin | null; areas: Area[]; onSaved: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(bin?.name ?? '');
  const [source, setSource] = useState<Bin['source']>('REAL');
  const [areaSel, setAreaSel] = useState(bin?.area_id ? String(bin.area_id) : '');
  const [newArea, setNewArea] = useState('');
  const [loc, setLoc] = useState<LocationValue>(() => initial(bin));
  const [warnings, setWarnings] = useState<LocationWarning[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);       // base64 chờ tải lên
  const [removePhoto, setRemovePhoto] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Ảnh hiện có cần header xác thực nên tải về dạng blob
  useEffect(() => {
    if (!bin?.has_photo) return;
    let url: string | null = null, dead = false;
    fetch(`/api/bins/${bin.id}/photo`, { headers: { authorization: `Bearer ${localStorage.getItem('token') ?? ''}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => { if (blob && !dead) { url = URL.createObjectURL(blob); setPreview(url); } })
      .catch(() => {});
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [bin?.id, bin?.has_photo]);

  const locationChanged = loc.lat !== (bin?.lat ?? null) || loc.lng !== (bin?.lng ?? null);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    try { setPhoto(await readPhoto(file)); setRemovePhoto(false); setError(''); } catch { setError('Không đọc được ảnh này'); }
  }

  async function resolveAreaId(): Promise<number | null> {
    if (areaSel !== NEW_AREA) return areaSel ? Number(areaSel) : null;
    const name = newArea.trim();
    if (!name) throw new Error('Nhập tên khu vực mới');
    const same = areas.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (same) return same.id;
    const a = await api<Area>('/areas', { method: 'POST', json: { name, description: '', center_lat: null, center_lng: null } });
    return a.id;
  }

  async function submit(e?: FormEvent, acknowledge = false) {
    e?.preventDefault();
    setError('');
    if (loc.lat !== null && loc.lng !== null && (!validLat(loc.lat) || !validLng(loc.lng))) return setError('Toạ độ không hợp lệ');
    const addressChanged = loc.address.trim() !== (bin?.address ?? '');
    if ((locationChanged || addressChanged) && loc.lat !== null && !loc.confirmed) return setError('Cần xác nhận vị trí trước khi lưu');
    setSaving(true);
    try {
      const area_id = await resolveAreaId();
      const info = { name: name.trim(), area_id, address: loc.address.trim() || null, location_note: loc.location_note.trim() || null };
      const withPin = loc.lat !== null && loc.lng !== null && (locationChanged || !bin);
      const pin = withPin ? { lat: loc.lat, lng: loc.lng, location_source: loc.location_source ?? 'MANUAL_PIN', location_accuracy_m: loc.location_accuracy_m } : {};
      let id = bin?.id;
      if (bin) {
        const r = await patchManagement(bin.id, { ...info, ...pin, ...(withPin ? { location_confirmed: true, acknowledge_warnings: acknowledge || undefined } : {}) });
        if (r.status === 409 && r.data?.warnings) { setWarnings(r.data.warnings); setError(r.data.error ?? 'Cần xác nhận cảnh báo vị trí'); return; }
        if (r.status >= 400) throw new Error(r.data?.error ?? `Lỗi ${r.status}`);
      } else {
        const hasPin = loc.lat !== null && loc.lng !== null;
        const r = await sendJson('POST', '/bins', {
          code: code.trim(), source, status: 'ACTIVE', ...DEVICE_DEFAULTS, ...info, lat: loc.lat, lng: loc.lng,
          location_source: loc.lat === null ? null : loc.location_source ?? 'MANUAL_PIN',
          ...(hasPin ? { location_accuracy_m: loc.location_accuracy_m, location_confirmed: true, acknowledge_warnings: acknowledge || undefined } : {}),
        });
        if (r.status === 409 && r.data?.warnings) { setWarnings(r.data.warnings); setError(r.data.error ?? 'Cần xác nhận cảnh báo vị trí'); return; }
        if (r.status >= 400) throw new Error(r.data?.error ?? `Lỗi ${r.status}`);
        id = (r.data as Bin).id;
      }
      if (photo) await api(`/bins/${id}/photo`, { method: 'PUT', json: { photo } });
      else if (removePhoto && bin?.has_photo) await api(`/bins/${id}/photo`, { method: 'DELETE' });
      setWarnings([]);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {error && <div className="card error" role="alert">{error}</div>}
      <div className="form">
        <label>Mã thùng (= tài khoản MQTT, không đổi được)
          <input required disabled={!!bin} value={bin?.code ?? code} onChange={(e) => setCode(e.target.value)} pattern="[A-Za-z0-9_\-]{1,32}" /></label>
        <label>Tên<input required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>
        {!bin && <label>Nguồn<select value={source} onChange={(e) => setSource(e.target.value as Bin['source'])}><option value="REAL">Thùng thật</option><option value="SIMULATED">Mô phỏng</option></select></label>}
        <label>Khu vực
          <select value={areaSel} onChange={(e) => setAreaSel(e.target.value)}>
            <option value="">— chưa gán —</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value={NEW_AREA}>+ Tạo khu vực mới…</option>
          </select>
        </label>
        {areaSel === NEW_AREA && <label>Tên khu vực mới<input required value={newArea} maxLength={100} onChange={(e) => setNewArea(e.target.value)} /></label>}
      </div>

      <h3 className="group">Vị trí</h3>
      <LocationPicker value={loc} warnings={warnings} disabled={saving}
        onChange={(v) => { setLoc(v); if (warnings.length) setWarnings([]); }}
        onAcknowledge={() => submit(undefined, true)} />

      <h3 className="group">Ảnh thùng</h3>
      {preview && !removePhoto && !photo && <img src={preview} alt={`Ảnh thùng ${bin?.code}`} style={{ maxWidth: 240, borderRadius: 8, display: 'block', marginBottom: 8 }} />}
      {photo && <img src={`data:image/jpeg;base64,${photo}`} alt="Ảnh mới chọn" style={{ maxWidth: 240, borderRadius: 8, display: 'block', marginBottom: 8 }} />}
      <div className="row">
        <label aria-label="Chọn ảnh thùng"><FileInput accept="image/*" disabled={saving} onChange={(e) => pickPhoto(e.target.files?.[0])} /></label>
        {(photo || (bin?.has_photo && !removePhoto)) && <button type="button" onClick={() => { setPhoto(null); setRemovePhoto(!!bin?.has_photo); }}>Bỏ ảnh</button>}
      </div>

      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={saving}>{saving ? 'Đang lưu…' : bin ? 'Lưu thông tin' : 'Thêm thùng'}</button>
        <button type="button" onClick={onCancel} disabled={saving}>Huỷ</button>
      </div>
      {!bin && <p className="muted">Thùng mới dùng cấu hình thiết bị mặc định; chỉnh ở nhóm &quot;Cấu hình thiết bị&quot; sau khi thêm.</p>}
    </form>
  );
}
