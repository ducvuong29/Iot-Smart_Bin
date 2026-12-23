'use client';
import { type FormEvent, useState } from 'react';
import { api, type IncidentStatus, type IncidentType } from '@/lib/api';
import { readPhoto } from '@/lib/photos';
import { FileInput } from '@/components/FileInput';

export const INCIDENT_TYPE_LABEL: Record<IncidentType, string> = {
  FULL: 'Thùng đầy', DAMAGED: 'Thùng hư hỏng', LID_BROKEN: 'Nắp thùng hỏng', ODOR: 'Mùi hôi', OVERFLOW: 'Rác tràn ra ngoài', OTHER: 'Khác',
};
export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  NEW: 'Mới', ACKNOWLEDGED: 'Đã tiếp nhận', IN_PROGRESS: 'Đang xử lý', DONE: 'Hoàn thành',
};

export type IncidentFormProps = {
  binId: number;
  binName?: string;
  onDone?: () => void; // gọi sau khi gửi phản ánh thành công
};

// Form báo sự cố (POST /incidents): loại, mô tả, ảnh tùy chọn, gắn với một thùng
export function IncidentForm({ binId, binName, onDone }: IncidentFormProps) {
  const [type, setType] = useState<IncidentType>('FULL');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/incidents', {
        method: 'POST', json: { bin_id: binId, type, description: description.trim(), ...(photo ? { photo } : {}) },
      });
      setSent(true);
      setDescription('');
      setPhoto('');
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return <div role="status">
      <p>Đã gửi phản ánh{binName ? ` về ${binName}` : ''}. Cảm ơn bạn.</p>
      <button type="button" onClick={() => setSent(false)}>Gửi phản ánh khác</button>
    </div>;
  }

  return (
    <form onSubmit={submit} aria-label="Báo sự cố">
      {binName && <p>Thùng: <b>{binName}</b></p>}
      <div className="form">
        <label>Loại sự cố
          <select value={type} onChange={(e) => setType(e.target.value as IncidentType)}>
            {(Object.keys(INCIDENT_TYPE_LABEL) as IncidentType[]).map((t) => <option key={t} value={t}>{INCIDENT_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label style={{ gridColumn: '1 / -1' }}>Mô tả (không bắt buộc)
          <textarea rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>Ảnh (không bắt buộc)
          <FileInput accept="image/*" capture="environment" disabled={busy} onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            setPhoto('');
            if (!file) return;
            try { setPhoto(await readPhoto(file)); setError(''); } catch { setError('Không đọc được ảnh, hãy chọn ảnh khác.'); }
          }} />
        </label>
      </div>
      {photo && <img src={`data:image/jpeg;base64,${photo}`} alt="Ảnh sự cố đã chọn" style={{ maxWidth: 240, borderRadius: 8, marginTop: 8 }} />}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row task-actions">
        <button className="primary" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi phản ánh'}</button>
      </div>
    </form>
  );
}
