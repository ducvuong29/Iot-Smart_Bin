'use client';
import { type FormEvent, useState } from 'react';
import { api, type Bin } from '@/lib/api';

const num = (v: FormDataEntryValue | null) => (v === null || v === '' ? null : Number(v));

// Cấu hình thiết bị (ngưỡng, hiệu chuẩn, chu kỳ): hành động riêng, đẩy xuống ESP32 chỉ khi có trường thật sự đổi.
export function AdminBinConfig({ bin, onSaved }: { bin: Bin; onSaved: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      height_cm: num(f.get('height_cm')), full_dist_cm: num(f.get('full_dist_cm')), warn_pct: num(f.get('warn_pct')),
      full_pct: num(f.get('full_pct')), period_s: num(f.get('period_s')), sample_s: num(f.get('sample_s')),
      change_pct: num(f.get('change_pct')), jump_pct: num(f.get('jump_pct')), confirm_pct: num(f.get('confirm_pct')),
      tolerance_cm: num(f.get('tolerance_cm')), drop_pct: num(f.get('drop_pct')), source: f.get('source'), status: f.get('status'),
    };
    if (!confirm(`Lưu cấu hình thiết bị của ${bin.code}? Nếu có thay đổi, cấu hình mới sẽ gửi xuống thiết bị.`)) return;
    setError('');
    setSaving(true);
    try {
      await api(`/bins/${bin.id}/config`, { method: 'PUT', json: body });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} key={bin.id}>
      {error && <div className="card error" role="alert">{error}</div>}
      <h3 className="group">Hiệu chuẩn và ngưỡng</h3>
      <div className="form">
        <label>Khoảng cách tới đáy khi rỗng (cm)<input name="height_cm" type="number" step="0.1" required defaultValue={bin.height_cm} /></label>
        <label>Khoảng cách tới vạch đầy (cm)<input name="full_dist_cm" type="number" step="0.1" required defaultValue={bin.full_dist_cm} /></label>
        <label>Ngưỡng sắp đầy (%)<input name="warn_pct" type="number" required defaultValue={bin.warn_pct} /></label>
        <label>Ngưỡng đầy (%)<input name="full_pct" type="number" required defaultValue={bin.full_pct} /></label>
      </div>
      <h3 className="group">Thông số đo và gửi</h3>
      <div className="form">
        <label>Đo mỗi (giây)<input name="sample_s" type="number" min="2" required defaultValue={bin.sample_s} /></label>
        <label>Chu kỳ gửi (giây)<input name="period_s" type="number" required defaultValue={bin.period_s} /></label>
        <label>Gửi ngay khi mức đầy đổi từ (%)<input name="change_pct" type="number" step="0.1" min="1" required defaultValue={bin.change_pct} /></label>
        <label>Mức nhảy cần xác nhận khi nắp không mở (%)<input name="jump_pct" type="number" step="0.1" min="5" required defaultValue={bin.jump_pct} /></label>
        <label>Mẫu xác nhận lệch dưới (%)<input name="confirm_pct" type="number" step="0.1" min="1" required defaultValue={bin.confirm_pct} /></label>
        <label>Sai số cho phép gần hơn vạch đầy (cm)<input name="tolerance_cm" type="number" step="0.1" min="0" required defaultValue={bin.tolerance_cm} /></label>
        <label>Giảm từ ngần này thì tính là đã thu gom (%)<input name="drop_pct" type="number" step="0.1" min="5" required defaultValue={bin.drop_pct} /></label>
        <label>Nguồn<select name="source" defaultValue={bin.source}><option value="REAL">Thùng thật</option><option value="SIMULATED">Mô phỏng</option></select></label>
        <label>Hiển thị<select name="status" defaultValue={bin.status}><option value="ACTIVE">Đang dùng</option><option value="HIDDEN">Ẩn</option></select></label>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu cấu hình thiết bị'}</button>
      </div>
    </form>
  );
}
