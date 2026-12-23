'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { BinMap } from '@/components/BinMap';
import { Shell } from '@/components/Shell';
import { api, type CollectionInbox, type CollectionTask, type DropPoint, fmtTime, getUser, useLive } from '@/lib/api';
import { demoPhoto, PHOTO_LABELS, type Photos, readPhoto } from './photos';

const STATUS: Record<CollectionTask['status'], string> = {
  OFFERED: 'Đang mời sinh viên', CLAIMED: 'Sinh viên đã nhận', REVIEW: 'Chờ duyệt minh chứng',
  COLLECTOR: 'Chờ nhân viên thu gom', APPROVED: 'Đã duyệt', COLLECTED: 'Đã thu gom', CANCELLED: 'Đã hủy',
};

const imageUrl = (photo: string) => `data:image/jpeg;base64,${photo}`;
const photoKinds = Object.keys(PHOTO_LABELS) as (keyof Photos)[];

export default function TasksPage() {
  return <Shell><Tasks /></Shell>;
}

function Tasks() {
  const role = getUser()?.role;
  const { data, error, reload } = useLive<CollectionInbox>('/collection-tasks', 'collection_tasks_changed');
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <h1>{role === 'STUDENT' ? 'Thu gom rác trong khuôn viên' : 'Nhiệm vụ thu gom'}</h1>
      {role === 'STUDENT' && <section className="card" aria-label="Điểm rèn luyện">
        <h2>Điểm rèn luyện mô phỏng</h2>
        <p><b>{data?.approved ?? 0} lượt đã duyệt</b> · {Math.min(data?.approved ?? 0, 5)}/5 lượt để nhận điểm</p>
        <progress value={Math.min(data?.approved ?? 0, 5)} max={5} aria-label="Tiến độ nhận điểm rèn luyện" />
        {(data?.approved ?? 0) >= 5 && <p><strong>Đã nhận 1 điểm rèn luyện mô phỏng.</strong></p>}
      </section>}
      {role === 'ADMIN' && data && <DropPointForm key={JSON.stringify(data.dropPoint)} point={data.dropPoint} reload={reload} />}
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p>Đang tải nhiệm vụ…</p>}
      {data && !data.tasks.length && <p className="card">Chưa có nhiệm vụ thu gom.</p>}
      {data?.tasks.map((task) => <TaskCard key={task.id} task={task} now={now} canClaim={data.canClaim} reload={reload} />)}
    </>
  );
}

function DropPointForm({ point, reload }: { point: DropPoint | null; reload: () => Promise<void> }) {
  const [coords, setCoords] = useState({ lat: point?.lat.toString() ?? '', lng: point?.lng.toString() ?? '' });
  const [picking, setPicking] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      await api('/collection-tasks/drop-point', {
        method: 'PUT', json: { name: form.get('name'), lat: Number(coords.lat), lng: Number(coords.lng) },
      });
      setMessage('Đã lưu điểm đổ rác.');
      await reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="card">
    <h2>Điểm đổ rác quy định</h2>
    {!point && <p>Thêm điểm đổ rác trong khuôn viên để sinh viên có thể nhận nhiệm vụ.</p>}
    <form onSubmit={submit}>
      <div className="form">
        <label>Tên điểm đổ rác<input name="name" maxLength={120} required defaultValue={point?.name} /></label>
        <label>Vĩ độ<input type="number" required step="any" value={coords.lat}
          onChange={(e) => setCoords({ ...coords, lat: e.target.value })} /></label>
        <label>Kinh độ<input type="number" required step="any" value={coords.lng}
          onChange={(e) => setCoords({ ...coords, lng: e.target.value })} /></label>
      </div>
      <div className="row task-actions">
        <button className="primary" disabled={busy}>Lưu điểm đổ rác</button>
        <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
          {picking ? 'Đóng bản đồ' : 'Chọn trên bản đồ'}
        </button>
        {message && <span role="status">{message}</span>}
      </div>
    </form>
    {picking && <BinMap bins={[]} height={320}
      onPick={({ lat, lng }) => setCoords({ lat: lat.toFixed(6), lng: lng.toFixed(6) })} />}
  </section>;
}

function TaskCard({ task, now, canClaim, reload }: {
  task: CollectionTask; now: number; canClaim: boolean; reload: () => Promise<void>;
}) {
  const role = getUser()?.role;
  const [photos, setPhotos] = useState<Photos>({ clean: '', disposal: '' });
  const [proof, setProof] = useState<Photos | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const remaining = Math.max(0, Math.ceil((Date.parse(task.offer_until) - now) / 1000));
  const studentClaimed = role === 'STUDENT' && task.status === 'CLAIMED';

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function act(action: string, json?: unknown) {
    return run(async () => {
      await api(`/collection-tasks/${task.id}/${action}`, { method: 'POST', json });
      setProof(null);
      setPhotos({ clean: '', disposal: '' });
      await reload();
    });
  }

  return (
    <article className="card task-card">
      <div className="row task-heading">
        <h2>{task.bin_name} <span className="muted">({task.bin_code})</span></h2>
        <span className="task-status">{STATUS[task.status]}</span>
      </div>
      {task.student_name && role === 'ADMIN' && <p>Sinh viên: {task.student_name}</p>}
      {task.status === 'OFFERED' && <p>
        {remaining > 0 ? `Còn ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} để sinh viên nhận việc.`
          : 'Đã hết thời gian ưu tiên sinh viên.'}
      </p>}
      {role === 'STUDENT' && task.review_note && <p role="status">Cần gửi lại minh chứng. Nhận xét: {task.review_note}</p>}
      {task.status === 'REVIEW' && task.submitted_at && <p>Đã nộp lúc {fmtTime(task.submitted_at)}.</p>}
      {(studentClaimed || task.status === 'COLLECTOR') && task.lat !== null && task.lng !== null &&
        <Location lat={task.lat} lng={task.lng}>Vị trí thùng</Location>}
      {studentClaimed && task.drop_point && <Location lat={task.drop_point.lat} lng={task.drop_point.lng}>
        Điểm đổ rác: {task.drop_point.name}
      </Location>}
      {error && <p className="error" role="alert">{error}</p>}
      {role === 'STUDENT' && task.status === 'OFFERED' && <>
        {!canClaim && <p>Quản trị viên chưa đặt điểm đổ rác.</p>}
        <button className="primary" disabled={busy || !canClaim || remaining === 0} onClick={() => act('claim')}>Nhận việc</button>
      </>}
      {studentClaimed && <form onSubmit={(e) => { e.preventDefault(); void act('proof', photos); }}>
        <h3>Minh chứng thu gom</h3>
        <div className="task-photos">
          {photoKinds.map((kind) => <div key={kind}>
            <label>{PHOTO_LABELS[kind]}<input type="file" accept="image/*" capture="environment" disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                setPhotos((previous) => ({ ...previous, [kind]: '' }));
                if (file) void run(async () => {
                  const image = await readPhoto(file);
                  setPhotos((previous) => ({ ...previous, [kind]: image }));
                });
              }} /></label>
            {task.source === 'SIMULATED' && <button type="button" disabled={busy}
              onClick={() => setPhotos({ ...photos, [kind]: demoPhoto(kind) })}>Chụp ảnh mô phỏng</button>}
            {photos[kind] && <img src={imageUrl(photos[kind])} alt={PHOTO_LABELS[kind]} />}
          </div>)}
        </div>
        <div className="row task-actions">
          <button className="primary" disabled={busy || !photos.clean || !photos.disposal}>Gửi minh chứng</button>
          <button type="button" disabled={busy} onClick={() => act('release')}>Chuyển cho nhân viên</button>
        </div>
      </form>}
      {task.status === 'COLLECTOR' && role !== 'STUDENT' &&
        <button className="primary task-actions" disabled={busy} onClick={() => act('finish')}>Xác nhận đã thu gom</button>}
      {role === 'ADMIN' && task.status === 'REVIEW' && (proof ? <form
        onSubmit={(event) => { event.preventDefault(); void act('reject', { note }); }}>
        <div className="task-photos">
          {photoKinds.map((kind) => <figure key={kind}>
            <img src={imageUrl(proof[kind])} alt={PHOTO_LABELS[kind]} />
            <figcaption>{PHOTO_LABELS[kind]}</figcaption>
          </figure>)}
        </div>
        <label>Lý do nếu yêu cầu gửi lại<input value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row task-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => act('finish')}>Duyệt minh chứng</button>
          <button type="submit" disabled={busy || !note.trim()}>Yêu cầu gửi lại</button>
        </div>
      </form> : <button disabled={busy} onClick={() => run(async () =>
        setProof(await api<Photos>(`/collection-tasks/${task.id}/proof`)))}>Xem hai ảnh minh chứng</button>)}
    </article>
  );
}

function Location({ lat, lng, children }: { lat: number; lng: number; children: React.ReactNode }) {
  return <p><a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=19/${lat}/${lng}`}
    target="_blank" rel="noreferrer">{children}</a> · {lat.toFixed(6)}, {lng.toFixed(6)}</p>;
}
