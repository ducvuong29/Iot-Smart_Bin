'use client';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { BinExplorer } from '@/components/BinExplorer';
import { FilterBar } from '@/components/FilterBar';
import { Shell, StateBadge } from '@/components/Shell';
import { type Alert, ALERT_LABEL, type Bin, fmtAgo, fmtFill, fmtTime, type Overview, type State, useLive } from '@/lib/api';
import { useFilters } from '@/lib/filters';

type Totals = Overview['totals'];
type StateChip = State | 'needs' | null;

export default function Dashboard() {
  return <Shell adminOnly><DashboardBody /></Shell>;
}

function DashboardBody() {
  const { query } = useFilters();
  const { data: ov, error } = useLive<Overview>(`/overview?${query}`);
  const { data: pr } = useLive<{ items: Bin[] }>(`/priority?${query}`);
  const { data: alerts } = useLive<Alert[]>(`/alerts?${query}`);
  const [chip, setChip] = useState<StateChip>(null);
  const [focus, setFocus] = useState<{ id: number; nonce: number } | null>(null);
  const explorer = useRef<HTMLDivElement>(null);

  const bins = pr?.items ?? [];
  const inSet = useMemo(() => new Set(bins.map((b) => b.id)), [bins]);
  const priority = bins.filter((b) => b.state === 'FULL' || b.state === 'WARN').slice(0, 8);
  const openAlerts = (alerts ?? []).filter((a) => a.resolved_at === null && inSet.has(a.bin_id));

  const show = (id: number) => {
    setFocus({ id, nonce: Date.now() });
    explorer.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const needsOn = chip === 'needs';
  const t = ov?.totals;
  const both = ov?.by_source;
  const sub = (pick: (x: Totals) => number) => both && <span>Thật {pick(both.REAL)} · Mô phỏng {pick(both.SIMULATED)}</span>;

  return (
    <>
      <h1>Tổng quan</h1>
      <FilterBar />
      {error && <div className="error" role="alert">{error}</div>}
      <p className="muted" role="status">Cập nhật lúc {ov ? fmtTime(ov.updated_at) : '…'} (tự làm mới khi có dữ liệu mới)</p>
      <div className="kpis">
        <div className="kpi"><b>{t?.bins ?? '—'}</b><span>Tổng số thùng</span>{sub((x) => x.bins)}</div>
        <button type="button" className="kpi" aria-pressed={needsOn} onClick={() => setChip(needsOn ? null : 'needs')}
          title={needsOn ? 'Đang lọc bản đồ, bấm để bỏ lọc' : 'Bấm để lọc bản đồ'}>
          <b style={{ color: '#c92a2a' }}>{t?.needs_collection ?? '—'}</b>
          <span>Cần thu gom</span>
          <span>{needsOn ? 'Đang lọc bản đồ · bấm để bỏ' : 'Đầy hoặc sắp đầy · bấm để lọc'}</span>
          {sub((x) => x.needs_collection)}
        </button>
        <div className="kpi"><b style={{ color: '#495057' }}>{t?.offline ?? '—'}</b><span>Mất kết nối</span>{sub((x) => x.offline)}</div>
        <div className="kpi">
          <b>{t?.collected_today_bins ?? '—'}</b><span>Thùng đã thu hôm nay</span>
          {t && <span title="Một thùng có thể được thu nhiều lần">{t.collected_today_events} lượt thu gom</span>}
          {sub((x) => x.collected_today_bins)}
        </div>
        <div className="kpi"><b>{t?.open_alerts ?? '—'}</b><span>Cảnh báo cảm biến đang mở</span></div>
        <div className="kpi"><b>{t?.open_incidents ?? '—'}</b><span>Phản ánh chưa xử lý xong</span></div>
        {t && t.missing_location > 0 && <div className="kpi"><b>{t.missing_location}</b><span>Thùng thiếu vị trí</span></div>}
      </div>

      <div className="grid">
        <div className="card">
          <h2>Ưu tiên thu gom</h2>
          {!priority.length ? <p className="muted">Hiện không có thùng đầy hoặc sắp đầy.</p> : (
            <ol className="item-list">
              {priority.map((b) => (
                <li key={b.id}>
                  <span className="item-main">
                    <StateBadge state={b.state} /> <Link href={`/bins/${b.id}`}><b>{b.name}</b></Link>
                    <span className="muted">{b.code} · {fmtFill(b)}</span>
                  </span>
                  {b.lat === null ? <span className="muted">Chưa có vị trí</span> : <button type="button" className="sm" onClick={() => show(b.id)}>Xem trên bản đồ</button>}
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2>Cảnh báo đang mở ({openAlerts.length})</h2>
            <Link href="/alerts">Trung tâm cảnh báo</Link>
          </div>
          {!openAlerts.length ? <p className="muted">Không có cảnh báo đang mở.</p> : (
            <ul className="item-list">
              {openAlerts.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <span className="item-main">
                    <span className={`badge s-${a.type}`}>{ALERT_LABEL[a.type] ?? a.type}</span>{' '}
                    <Link href={`/bins/${a.bin_id}`}><b>{a.bin_name}</b></Link>
                    <span className="muted">{a.bin_code} · {fmtAgo(a.created_at)}</span>
                  </span>
                  <button type="button" className="sm" onClick={() => show(a.bin_id)}>Xem trên bản đồ</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card" ref={explorer}>
        <h2>Bản đồ và danh sách thùng</h2>
        <BinExplorer mode="view" stateFilter={chip} onStateFilterChange={setChip} focus={focus} />
      </div>
    </>
  );
}
