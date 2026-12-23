'use client';
import { useState } from 'react';
import { AdminAreas } from '@/components/AdminAreas';
import { AdminBinConfig } from '@/components/AdminBinConfig';
import { AdminBinForm } from '@/components/AdminBinForm';
import { AdminDepots } from '@/components/AdminDepots';
import { AdminUsers, type UserRow } from '@/components/AdminUsers';
import { Shell, StateBadge } from '@/components/Shell';
import { isOnCampus } from '@/lib/campus';
import { api, type Area, type Bin, useLive, useSocket } from '@/lib/api';

type DeletedBin = { id: number; code: string; name: string; deleted_at: string };

export default function AdminPage() {
  return <Shell adminOnly><Admin /></Shell>;
}

function Admin() {
  const { data: bins, reload: reloadBins } = useLive<Bin[]>('/bins?all=1&source=both');
  const { data: deleted, reload: reloadDeleted } = useLive<DeletedBin[]>('/bins/deleted');
  const { data: areas, reload: reloadAreas } = useLive<Area[]>('/areas');
  const { data: users, reload: reloadUsers } = useLive<UserRow[]>('/users');
  // editing: null = đóng, 'new' = thêm thùng, Bin = sửa thùng
  const [editing, setEditing] = useState<Bin | 'new' | null>(null);
  const [error, setError] = useState('');
  const [replies, setReplies] = useState<string[]>([]);

  useSocket((msg) => {
    if (msg.type !== 'reply') return;
    const bin = bins?.find((b) => b.id === msg.bin_id);
    setReplies((r) => [`${new Date().toLocaleTimeString('vi-VN')} ${bin?.code ?? msg.bin_id}: ${JSON.stringify(msg.data)}`, ...r].slice(0, 8));
    reloadBins();
  });

  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); }
  };

  const command = (bin: Bin, cmd: string, target?: string) =>
    run(() => api(`/bins/${bin.id}/command`, { method: 'POST', json: { cmd, target } }));

  const fillDemo = (bin: Bin) => run(async () => {
    await api(`/collection-tasks/demo/${bin.id}`, { method: 'POST' });
    await reloadBins();
  });

  const saved = () => { setEditing(null); reloadBins(); reloadAreas(); };
  // Bản mới nhất của thùng đang sửa (danh sách tự làm mới qua WebSocket)
  const bin = editing && editing !== 'new' ? bins?.find((x) => x.id === editing.id) ?? editing : null;

  return (
    <>
      <h1>Quản trị</h1>
      {error && <div className="card error" role="alert">{error}</div>}

      {editing && (
        <div className="card">
          <h2>{bin ? `Sửa thông tin thùng ${bin.code}` : 'Thêm thùng'}</h2>
          <AdminBinForm key={bin?.id ?? 'new'} bin={bin} areas={areas ?? []} onSaved={saved} onCancel={() => setEditing(null)} />
        </div>
      )}
      {bin && (
        <div className="card">
          <h2>Cấu hình thiết bị {bin.code}</h2>
          <p className="muted">Tách riêng khỏi thông tin quản lý: chỉ lưu ở đây mới gửi cấu hình xuống thiết bị</p>
          <AdminBinConfig bin={bin} onSaved={() => { reloadBins(); }} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Danh sách thùng</h2>
          {!editing && <button className="primary" onClick={() => setEditing('new')}>Thêm thùng</button>}
        </div>
        <div className="table-box">
          <table className="wide">
            <thead><tr><th>Mã</th><th>Tên</th><th>Khu vực</th><th>Địa chỉ</th><th>Trạng thái</th><th></th></tr></thead>
            <tbody>
              {bins?.map((b) => (
                <tr key={b.id} style={{ opacity: b.status === 'HIDDEN' ? 0.5 : 1 }}>
                  <td className="nowrap">{b.code}</td><td className="w-name">{b.name}{b.status === 'HIDDEN' && ' (ẩn)'}</td><td className="w-name">{b.area_name ?? '—'}</td>
                  <td className="w-addr">{b.address ?? (b.lat === null ? 'Thiếu vị trí' : '—')}</td>
                  <td><StateBadge state={b.state} /></td>
                  <td><div className="row actions">
                    <button onClick={() => { setEditing(b); scrollTo({ top: 0, behavior: 'smooth' }); }}>Sửa</button>
                    <button onClick={() => run(async () => {
                      await api(`/bins/${b.id}/visibility`, { method: 'POST', json: { hidden: b.status === 'ACTIVE' } });
                      reloadBins();
                    })}>{b.status === 'ACTIVE' ? 'Ẩn' : 'Hiện lại'}</button>
                    <button className="danger" onClick={() => confirm(`Xoá thùng ${b.code}? Lịch sử vẫn được giữ, khôi phục được ở mục "Thùng đã xoá".`) && run(async () => {
                      await api(`/bins/${b.id}`, { method: 'DELETE' });
                      if (bin?.id === b.id) setEditing(null);
                      reloadBins(); reloadDeleted();
                    })}>Xoá</button>
                    {b.source === 'SIMULATED' && b.status === 'ACTIVE' && isOnCampus(b.lat, b.lng) &&
                      <button onClick={() => fillDemo(b)}>Mô phỏng thùng đầy</button>}
                    {b.source === 'REAL' && b.status === 'ACTIVE' && <>
                      <button onClick={() => command(b, 'ping')}>Ping</button>
                      <button onClick={() => command(b, 'calibrate', 'empty')} title="Thùng rỗng, nắp đóng">Đo mốc rỗng</button>
                      <button onClick={() => command(b, 'calibrate', 'full')} title="Đặt vật phẳng ở vạch đầy, nắp đóng">Đo mốc đầy</button>
                    </>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!!replies.length && <><h2 style={{ marginTop: 16 }}>Phản hồi từ thiết bị</h2>{replies.map((r) => <div key={r} className="muted">{r}</div>)}</>}
        {!!deleted?.length && <>
          <h2 style={{ marginTop: 16 }}>Thùng đã xoá</h2>
          <div className="table-box"><table><tbody>{deleted.map((d) => (
            <tr key={d.id}>
              <td className="nowrap">{d.code}</td><td>{d.name}</td><td className="muted">Xoá lúc {new Date(d.deleted_at).toLocaleString('vi-VN')}</td>
              <td><button onClick={() => run(async () => {
                await api(`/bins/${d.id}/restore`, { method: 'POST' });
                reloadBins(); reloadDeleted();
              })}>Khôi phục</button></td>
            </tr>
          ))}</tbody></table></div>
        </>}
      </div>

      <AdminAreas areas={areas ?? []} onChanged={() => { reloadAreas(); reloadBins(); }} />
      <AdminDepots />
      <AdminUsers users={users ?? []} onChanged={reloadUsers} />
    </>
  );
}
