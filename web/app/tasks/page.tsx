'use client';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { CampusMap } from '@/components/CampusMap';
import { IncidentForm } from '@/components/IncidentForm';
import { Shell, SourceBadge } from '@/components/Shell';
import {
  api, type Bin, type CollectionInbox, type CollectionTask, type DropPoint, fmtDistance, fmtFill, fmtTime, getUser, type LookupBin,
  type Place, STATE_ICON, STATE_LABEL, useLive,
} from '@/lib/api';
import { demoPhoto, PHOTO_LABELS, type Photos, readPhoto } from '@/lib/photos';
import { FileInput } from '@/components/FileInput';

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
  const [selection, setSelection] = useState<{ id: number } | null>(null);
  const tasks = data?.tasks;
  const locations = useMemo(() => {
    const result = new Map<number, Place[]>();
    for (const task of tasks ?? []) {
      if (task.lat === null || task.lng === null || ['APPROVED', 'CANCELLED', 'COLLECTED'].includes(task.status)) continue;
      const points: Place[] = [{ lat: task.lat, lng: task.lng, label: task.bin_code, binId: task.bin_id }];
      if (task.drop_point) points.push({ ...task.drop_point, label: task.drop_point.name });
      result.set(task.id, points);
    }
    return result;
  }, [tasks]);
  const places = useMemo(() => [...locations.values()].flat().filter((p, i, all) =>
    all.findIndex((other) => other.lat === p.lat && other.lng === p.lng && other.label === p.label) === i), [locations]);
  const focused = selection ? locations.get(selection.id) : undefined;
  const focus = useMemo<Place[] | undefined>(() => focused ? focused.map((point) => ({ ...point })) : undefined,
    [selection, focused?.[0].lat, focused?.[0].lng, focused?.[1]?.lat, focused?.[1]?.lng]);
  const mapRef = useRef<HTMLElement>(null);
  const approved = data?.approved ?? 0;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <div className="task-page-heading">
        <h1>{role === 'STUDENT' ? 'Thu gom rác trong khuôn viên' : 'Nhiệm vụ thu gom'}</h1>
        {role === 'STUDENT' && <section className="task-progress" aria-label="Điểm rèn luyện">
          <b>{Math.min(approved, 5)}/5 lượt được duyệt</b>
          <progress value={Math.min(approved, 5)} max={5} aria-label="Tiến độ nhận điểm rèn luyện" />
          {approved >= 5 && <span>Đã nhận 1 điểm rèn luyện mô phỏng</span>}
        </section>}
      </div>
      {role === 'STUDENT' && <StudentTools />}
      <div className="task-workspace">
        <section className="card task-map-panel" ref={mapRef} aria-label="Bản đồ nhiệm vụ">
          <h2>Bản đồ khuôn viên HUST</h2>
          <CampusMap bins={[]} places={places} focus={focus} height="clamp(340px, 60vh, 680px)" />
          {places.length ? <div className="task-map-legend">
            <span>Thùng cần thu gom</span>
            {places.some((p) => !p.binId) && <span>Điểm đổ rác</span>}
          </div> : <p className="muted">
            {role === 'STUDENT' ? 'Vị trí thùng và điểm đổ rác hiện sau khi bạn nhận việc' : 'Chưa có nhiệm vụ có vị trí trên bản đồ'}
          </p>}
        </section>
        <div className="task-queue">
          <h2>{role === 'STUDENT' ? 'Việc của bạn' : 'Danh sách nhiệm vụ'}</h2>
          {error && <p className="error" role="alert">{error}</p>}
          {!data && !error && <p className="muted">Đang tải nhiệm vụ…</p>}
          {data && !tasks?.length && <p className="muted">Chưa có nhiệm vụ thu gom</p>}
          {tasks?.map((task) => <TaskCard key={task.id} task={task} now={now} canClaim={data!.canClaim} reload={reload}
            selected={focus !== undefined && selection?.id === task.id}
            onLocate={locations.has(task.id) ? () => {
              setSelection({ id: task.id });
              mapRef.current?.scrollIntoView({ block: 'nearest' });
            } : undefined} />)}
        </div>
      </div>
      {role === 'ADMIN' && data && <>
        <DropPointForm key={JSON.stringify(data.dropPoint)} point={data.dropPoint} reload={reload} />
        <section className="card">
          <h2>Các điểm đang dùng</h2>
          <ul>{data.dropPoints.map(({ id, name, lat, lng }) => <li key={id}>{name} · {lat}, {lng}</li>)}</ul>
        </section>
      </>}
    </>
  );
}

type NearBin = Pick<Bin, 'id' | 'code' | 'name' | 'state' | 'fill_pct' | 'awaiting_reading' | 'source'> & { distance_m: number };

// Sinh viên: tìm thùng gần nhất còn chỗ (vị trí chỉ lấy khi bấm nút) và báo sự cố cho một thùng
function StudentTools() {
  const [near, setNear] = useState<NearBin[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<{ id: number; name: string } | null>(null);
  const [code, setCode] = useState('');

  function locate() {
    setMessage('');
    if (!navigator.geolocation) return setMessage('Trình duyệt không hỗ trợ định vị. Hãy nhập mã thùng.');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const res = await api<{ items: NearBin[] } | NearBin[]>(`/student/nearest-bins?lat=${coords.latitude}&lng=${coords.longitude}&limit=5`);
        const items = Array.isArray(res) ? res : res.items;
        setNear(items);
        if (!items.length) setMessage('Hiện chưa có thùng nào còn chỗ gần bạn.');
      } catch (e) { setMessage((e as Error).message); }
      finally { setBusy(false); }
    }, () => {
      setBusy(false);
      setMessage('Không lấy được vị trí (cần cho phép định vị và HTTPS). Bạn vẫn có thể báo sự cố bằng mã thùng.');
    }, { enableHighAccuracy: true, timeout: 10_000 });
  }

  async function findCode(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    try {
      const bin = await api<LookupBin>(`/lookup/bins/by-code/${encodeURIComponent(code.trim())}`);
      setTarget({ id: bin.id, name: `${bin.name} (${bin.code})` });
    } catch (e) { setMessage((e as Error).message); }
  }

  return <section className="card" aria-label="Thùng gần nhất và báo sự cố">
    <h2>Thùng gần nhất còn chỗ</h2>
    <div className="row task-actions">
      <button className="primary" disabled={busy} onClick={locate}>{busy ? 'Đang định vị…' : 'Tìm thùng gần tôi'}</button>
    </div>
    {message && <p role="status">{message}</p>}
    {near && <ul>{near.map((b) => <li key={b.id} className="row">
      <span><b>{b.name}</b> ({b.code}) <SourceBadge source={b.source} /> · {fmtDistance(b.distance_m)} · <span aria-hidden="true">{STATE_ICON[b.state]}</span> {STATE_LABEL[b.state]}
        {' '}· {fmtFill(b)}</span>
      <button type="button" onClick={() => setTarget({ id: b.id, name: `${b.name} (${b.code})` })}>Báo sự cố</button>
    </li>)}</ul>}
    <h2>Báo sự cố</h2>
    <form className="row" onSubmit={findCode}>
      <label>Mã thùng<input value={code} onChange={(e) => setCode(e.target.value)} required maxLength={40} /></label>
      <button>Chọn thùng</button>
    </form>
    {target && <>
      <IncidentForm binId={target.id} binName={target.name} />
      <button type="button" onClick={() => setTarget(null)}>Đóng</button>
    </>}
  </section>;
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
    <h2>Điểm đổ rác chính</h2>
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
    {picking && <CampusMap bins={[]} height={320}
      onPick={({ lat, lng }) => setCoords({ lat: lat.toFixed(6), lng: lng.toFixed(6) })} />}
  </section>;
}

function TaskCard({ task, now, canClaim, reload, selected, onLocate }: {
  task: CollectionTask; now: number; canClaim: boolean; reload: () => Promise<void>;
  selected: boolean; onLocate?: () => void;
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
    <article className="task-card" data-selected={selected}>
      <div className="row task-heading">
        <h2>{task.bin_name} <span className="muted">({task.bin_code})</span></h2>
        <span className="task-status">{STATUS[task.status]}</span>
      </div>
      {onLocate && <button type="button" className="task-locate" aria-pressed={selected} onClick={onLocate}>Xem trên bản đồ</button>}
      {task.student_name && role === 'ADMIN' && <p>Sinh viên: {task.student_name}</p>}
      {task.status === 'OFFERED' && <p>
        {remaining > 0 ? `Còn ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} để sinh viên nhận việc`
          : 'Đã hết thời gian ưu tiên sinh viên'}
      </p>}
      {role === 'STUDENT' && task.review_note && <p role="status">Cần gửi lại minh chứng. Nhận xét: {task.review_note}</p>}
      {task.status === 'REVIEW' && task.submitted_at && <p>Đã nộp lúc {fmtTime(task.submitted_at)}</p>}
      {(studentClaimed || task.status === 'COLLECTOR') && task.lat !== null && task.lng !== null &&
        <Location lat={task.lat} lng={task.lng}>Vị trí thùng</Location>}
      {studentClaimed && task.drop_point && <Location lat={task.drop_point.lat} lng={task.drop_point.lng}>
        Điểm đổ rác: {task.drop_point.name}
      </Location>}
      {error && <p className="error" role="alert">{error}</p>}
      {role === 'STUDENT' && task.status === 'OFFERED' && <>
        {!canClaim && <p className="muted">Quản trị viên chưa đặt điểm đổ rác</p>}
        <button className="primary" disabled={busy || !canClaim || remaining === 0} onClick={() => act('claim')}>Nhận việc</button>
      </>}
      {studentClaimed && <form onSubmit={(e) => { e.preventDefault(); void act('proof', photos); }}>
        <h3>Minh chứng thu gom</h3>
        <div className="task-photos">
          {photoKinds.map((kind) => <div key={kind}>
            <label>{PHOTO_LABELS[kind]}<FileInput accept="image/*" capture="environment" disabled={busy}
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
