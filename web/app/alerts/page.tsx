'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { INCIDENT_STATUS_LABEL, INCIDENT_TYPE_LABEL } from '@/components/IncidentForm';
import { FilterBar } from '@/components/FilterBar';
import { Shell, SourceBadge } from '@/components/Shell';
import { type Alert, ALERT_LABEL, api, fmtTime, getUser, type Incident, type IncidentStatus, useLive } from '@/lib/api';
import { useFilters } from '@/lib/filters';

const CHAIN: IncidentStatus[] = ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'DONE'];
const NEXT_LABEL: Partial<Record<IncidentStatus, { to: IncidentStatus; label: string }>> = {
  NEW: { to: 'ACKNOWLEDGED', label: 'Tiếp nhận' },
  ACKNOWLEDGED: { to: 'IN_PROGRESS', label: 'Bắt đầu xử lý' },
  IN_PROGRESS: { to: 'DONE', label: 'Hoàn thành' },
};

export default function AlertsPage() {
  return <Shell><Alerts /></Shell>;
}

function Alerts() {
  const [tab, setTab] = useState<'sensor' | 'incident'>('sensor');
  const { query } = useFilters();
  const { data: alerts } = useLive<Alert[]>(`/alerts?${query}`);
  const { data: incidents } = useLive<Incident[]>('/incidents', 'incident_changed');
  const openIncidents = incidents?.filter((i) => i.status !== 'DONE').length ?? 0;
  return (
    <>
      <h1>Trung tâm cảnh báo</h1>
      <FilterBar />
      <div className="filterbar">
        <div className="segmented" role="group" aria-label="Loại cảnh báo">
          <button type="button" aria-pressed={tab === 'sensor'} onClick={() => setTab('sensor')}>Cảm biến ({alerts?.length ?? 0})</button>
          <button type="button" aria-pressed={tab === 'incident'} onClick={() => setTab('incident')}>Phản ánh ({openIncidents})</button>
        </div>
      </div>
      {tab === 'sensor' ? <SensorAlerts /> : <IncidentList />}
    </>
  );
}

function SensorAlerts() {
  const { query } = useFilters();
  const { data, error, reload } = useLive<Alert[]>(`/alerts?${query}`);
  const [msg, setMsg] = useState('');
  async function resolve(id: number) {
    try { await api(`/alerts/${id}/resolve`, { method: 'POST' }); setMsg(''); await reload(); } catch (e) { setMsg((e as Error).message); }
  }
  return (
    <section className="card">
      <h2>Cảnh báo từ cảm biến</h2>
      <p className="muted">Thiết bị tự phát hiện: đầy, sắp đầy, mất kết nối, cảm biến bất thường. Bấm tên thùng để xem hồ sơ</p>
      {(error || msg) && <p className="error" role="alert">{error || msg}</p>}
      {!data && !error && <p className="muted">Đang tải…</p>}
      {data && !data.length && <p className="muted">Không có cảnh báo cảm biến đang mở</p>}
      {!!data?.length && <div className="table-box"><table>
        <thead><tr><th>Loại</th><th>Thùng</th><th>Mã</th><th>Từ lúc</th><th>Chi tiết</th><th /></tr></thead>
        <tbody>{data.map((a) => <tr key={a.id}>
          <td><span className={`badge s-${a.type}`}>{ALERT_LABEL[a.type] ?? a.type}</span></td>
          <td><Link className="name-link" href={`/bins/${a.bin_id}`}>{a.bin_name}</Link> <SourceBadge source={a.source} /></td>
          <td className="nowrap">{a.bin_code}</td>
          <td className="nowrap">{fmtTime(a.created_at)}</td>
          <td>{a.detail ?? <span className="muted">Không có số liệu</span>}</td>
          <td><button className="sm" onClick={() => resolve(a.id)}>Đã xử lý</button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function IncidentList() {
  const { data, error, reload } = useLive<Incident[]>('/incidents', 'incident_changed');
  const [show, setShow] = useState<'open' | 'all'>('open');
  const list = data?.filter((i) => show === 'all' || i.status !== 'DONE');
  return (
    <section className="card">
      <h2>Phản ánh từ cộng đồng</h2>
      <p className="muted">Người dùng báo, tách riêng khỏi cảnh báo cảm biến</p>
      <div className="segmented" role="group" aria-label="Lọc phản ánh">
        <button type="button" aria-pressed={show === 'open'} onClick={() => setShow('open')}>Chưa hoàn thành</button>
        <button type="button" aria-pressed={show === 'all'} onClick={() => setShow('all')}>Tất cả</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Đang tải…</p>}
      {list && !list.length && <p className="muted">Không có phản ánh</p>}
      {list?.map((i) => <IncidentCard key={i.id} incident={i} reload={reload} />)}
    </section>
  );
}

function IncidentCard({ incident: i, reload }: { incident: Incident; reload: () => Promise<void> }) {
  const me = getUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState('');
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  const next = NEXT_LABEL[i.status];
  // Giống backend: tiếp nhận thì ai cũng được; các bước sau chỉ người phụ trách hoặc quản trị
  const canAdvance = !!next && !!me && (i.status === 'NEW' || me.role === 'ADMIN' || i.assignee_id === me.id);
  const at = (s: IncidentStatus) => i.history.find((h) => h.to_status === s);

  async function advance() {
    if (!next) return;
    setBusy(true);
    setError('');
    try { await api(`/incidents/${i.id}/status`, { method: 'POST', json: { to: next.to } }); await reload(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  // Ảnh cần token nên tải bằng fetch rồi hiển thị bằng blob; máy chủ kiểm tra quyền
  async function showPhoto() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/incidents/${i.id}/photo`, { headers: { authorization: `Bearer ${localStorage.getItem('token') ?? ''}` } });
      if (!res.ok) throw new Error(res.status === 403 ? 'Bạn không có quyền xem ảnh này' : `Lỗi ${res.status}`);
      setPhoto(URL.createObjectURL(await res.blob()));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <article className="task-card">
      <div className="row task-heading">
        <h3><Link className="name-link" href={`/bins/${i.bin_id}`}>{i.bin_name}</Link> <span className="muted nowrap">({i.bin_code})</span> · {INCIDENT_TYPE_LABEL[i.type]}</h3>
        <span className="task-status">{INCIDENT_STATUS_LABEL[i.status]}</span>
      </div>
      {i.description && <p>{i.description}</p>}
      <p className="muted">Người báo: {i.reporter_name} · Người phụ trách: {i.assignee_name ?? 'chưa có'}</p>
      <ol aria-label="Tiến trình xử lý" className="steps">
        {CHAIN.map((s) => {
          const h = at(s);
          return <li key={s} aria-current={i.status === s ? 'step' : undefined} className={h ? undefined : 'muted'}>
            <span className={`dot ${h ? 'on' : 'hollow'}`} aria-hidden="true" />
            <span><span className="step-name">{INCIDENT_STATUS_LABEL[s]}</span> {h ? `${fmtTime(h.at)} · ${h.actor_name}` : <span className="sr-only">chưa</span>}</span>
          </li>;
        })}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row task-actions">
        {canAdvance && next && <button className="primary" disabled={busy} onClick={advance}>{next.label}</button>}
        {i.has_photo && !photo && <button disabled={busy} onClick={showPhoto}>Xem ảnh</button>}
      </div>
      {photo && <img src={photo} alt="Ảnh sự cố" style={{ maxWidth: 320, borderRadius: 8 }} />}
    </article>
  );
}
