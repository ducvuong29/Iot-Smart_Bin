'use client';
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bars, type BarDatum } from '@/components/Bars';
import { FilterBar } from '@/components/FilterBar';
import { HeatMapCard } from '@/components/HeatMapCard';
import { ReportExport } from '@/components/ReportExport';
import { Shell } from '@/components/Shell';
import { type Heatmap, type Preset, SOURCE_LABEL, STATE_ICON, STATE_LABEL, type State, type StatsSummary, useLive } from '@/lib/api';
import { useFilters } from '@/lib/filters';

const PRESETS: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' }, { id: 'yesterday', label: 'Hôm qua' },
  { id: '7d', label: '7 ngày' }, { id: '30d', label: '30 ngày' }, { id: 'custom', label: 'Tuỳ chọn' },
];
const STATES: State[] = ['FULL', 'WARN', 'NORMAL', 'UNKNOWN', 'OFFLINE'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nf = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div className="muted">{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700 }}>{value}</div>
      {note && <div className="muted">{note}</div>}
    </div>
  );
}

function Reports() {
  const router = useRouter();
  const sp = useSearchParams();
  const { filters, query } = useFilters();
  const rawPreset = sp.get('preset');
  const preset: Preset = PRESETS.some((p) => p.id === rawPreset) ? (rawPreset as Preset) : '7d';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const customReady = preset !== 'custom' || (DAY.test(from) && DAY.test(to) && from <= to);

  // Bộ lọc dùng chung cho thống kê, bản đồ, xuất và liên kết /history: giữ nguyên từng tham số
  const q = new URLSearchParams(query);
  q.set('preset', preset);
  if (preset === 'custom') { q.set('from', from); q.set('to', to); }
  const qs = q.toString();

  // Số liệu theo kỳ: làm mới 30 s một lần, không tải lại theo từng bản tin cảm biến (mô phỏng gửi vài giây một lần)
  const stats = useLive<StatsSummary>(customReady ? `/stats/summary?${qs}` : null, undefined, { socket: false });
  const heat = useLive<Heatmap>(customReady ? `/stats/heatmap?${qs}` : null, undefined, { socket: false });
  const s = stats.data;

  const setPeriod = (next: Record<string, string>) => {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(next)) v ? n.set(k, v) : n.delete(k);
    router.replace(`/reports?${n.toString()}`);
  };
  const historyHref = (extra: Record<string, string> = {}) => {
    const h = new URLSearchParams(query);
    h.set('preset', 'custom');
    h.set('from', extra.from ?? s?.period.first_day ?? from);
    h.set('to', extra.to ?? s?.period.last_day ?? to);
    if (extra.area !== undefined) h.set('area', extra.area);
    if (extra.hour !== undefined) h.set('hour', extra.hour);
    return `/history?${h.toString()}`;
  };

  const perDay: BarDatum[] = (s?.per_day ?? []).map((d) => ({
    key: d.day, label: d.day.slice(8) + '/' + d.day.slice(5, 7), value: d.count, href: historyHref({ from: d.day, to: d.day }),
  }));
  // Cột giờ dẫn tới nhật ký cùng kỳ và bộ lọc, thêm lọc theo giờ đó
  const perHour: BarDatum[] = Array.from({ length: 24 }, (_, h) => {
    const c = s?.per_hour.find((x) => x.hour === h)?.count ?? 0;
    return { key: `h${h}`, label: `${h}h`, value: c, href: historyHref({ hour: String(h) }) };
  });
  const byArea: BarDatum[] = (s?.by_area ?? []).map((a) => ({
    key: String(a.area_id ?? 'none'), label: a.area, value: a.count, href: historyHref({ area: a.area_id === null ? 'none' : String(a.area_id) }),
  }));
  // Đủ 24 giờ để trục giờ thẳng hàng với biểu đồ lượt thu; giờ không có số đo để trống (null), không vẽ thành 0
  const fillHour: BarDatum[] = s?.fill_by_hour.length ? Array.from({ length: 24 }, (_, h) => (
    { key: `f${h}`, label: `${h}h`, value: s.fill_by_hour.find((f) => f.hour === h)?.avg_fill ?? null })) : [];
  const states: BarDatum[] = s ? STATES.map((k) => ({ key: k, label: `${STATE_ICON[k]} ${STATE_LABEL[k]}`, value: s.state_distribution[k] ?? 0 })) : [];
  const delta = s?.totals.delta_pct;
  const sim = filters.source !== 'real';

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Thống kê thu gom {sim && <span className="badge-sim">Mô phỏng</span>}</h1>
        <ReportExport query={qs} />
      </div>
      <FilterBar>
        <div role="group" aria-label="Khoảng thời gian" className="segmented">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={preset === p.id}
              onClick={() => setPeriod({ preset: p.id, from: p.id === 'custom' ? from : '', to: p.id === 'custom' ? to : '' })}>{p.label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <label>Từ ngày<input type="date" value={from} onChange={(e) => setPeriod({ from: e.target.value })} /></label>
            <label>Đến ngày<input type="date" value={to} onChange={(e) => setPeriod({ to: e.target.value })} /></label>
          </>
        )}
      </FilterBar>
      {!customReady && <p role="alert">Chọn ngày bắt đầu và kết thúc hợp lệ (bắt đầu không sau kết thúc).</p>}
      {stats.error && <p role="alert" style={{ color: 'var(--danger)' }}>{stats.error}</p>}
      {customReady && !s && !stats.error && <p className="muted">Đang tải…</p>}

      {s && (
        <>
          <p className="muted">Kỳ: {s.period.first_day} đến {s.period.last_day} ({s.period.days} ngày, giờ Việt Nam). Kỳ trước: {s.previous.first_day} đến {s.previous.last_day}.</p>
          <div className="grid" style={{ marginBottom: 16 }}>
            <Stat label="Lượt thu gom" value={`${s.totals.events}`}
              note={`${s.totals.bins_with_events} thùng${filters.source === 'both' ? ` · Thật ${s.totals.by_source.REAL}, ${SOURCE_LABEL.SIMULATED} ${s.totals.by_source.SIMULATED}` : ''}`} />
            <Stat label="So với kỳ trước" value={delta === null || delta === undefined ? '—' : `${delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : ''}${nf(delta)}%`}
              note={delta === null || delta === undefined ? 'Kỳ trước không có lượt nào nên không so sánh được' : `Kỳ trước: ${s.totals.previous_events} lượt`} />
            <Stat label="Mức đầy trung bình trước khi thu" value={s.fill_before.avg === null ? '—' : `${nf(s.fill_before.avg)}%`}
              note={s.fill_before.samples === 0 ? 'Chưa có lượt nào ghi mức đầy trước khi thu' : `Dựa trên ${s.fill_before.samples} lượt có số đo`} />
            <Stat label="Khoảng cách giữa hai lượt thu" value={s.interval_h.avg === null ? '—' : `${nf(s.interval_h.avg)} giờ`}
              note={s.interval_h.samples === 0 ? 'Cần ít nhất hai lượt của cùng một thùng' : `Dựa trên ${s.interval_h.samples} khoảng`} />
            <Stat label="Thời gian phản ứng (đầy đến khi thu)" value={s.reaction_h.avg === null ? '—' : `${nf(s.reaction_h.avg)} giờ`}
              note={`${s.reaction_h.samples} chu kỳ tính được; ${s.reaction_h.insufficient} chu kỳ thiếu dữ liệu nên bị bỏ`} />
            <Stat label="Thiết bị đang online" value={`${s.online.online}/${s.online.total}`} note="Tại thời điểm xem, không phụ thuộc kỳ đã chọn" />
          </div>
          {filters.source === 'both' && (
            <p className="muted">Tổng riêng từng nguồn: Thật {s.totals.by_source.REAL} lượt; Mô phỏng {s.totals.by_source.SIMULATED} lượt (dữ liệu giả lập).</p>
          )}
          {s.data_quality.missing_fill_before > 0 && (
            <p className="muted">{s.data_quality.missing_fill_before} lượt thiếu mức đầy trước khi thu; {s.data_quality.pending_verification} lượt chờ xác minh.</p>
          )}

          <div className="grid">
            <div className="card"><h2>Lượt thu gom theo ngày</h2>
              <p className="muted">Bấm vào cột để xem nhật ký của ngày đó.</p>
              <Bars data={perDay} unit="lượt thu gom" ariaLabel="Số lượt thu gom theo ngày" /></div>
            <div className="card"><h2>Lượt thu gom theo giờ trong ngày</h2>
              <p className="muted">Bấm vào cột để xem nhật ký của giờ đó trong cả kỳ.</p>
              <Bars data={perHour} unit="lượt thu gom" ariaLabel="Số lượt thu gom theo giờ" /></div>
            <div className="card"><h2>Theo khu vực</h2>
              <Bars data={byArea} unit="lượt thu gom" ariaLabel="Số lượt thu gom theo khu vực" layout="horizontal" /></div>
            <div className="card"><h2>Mức đầy trung bình theo giờ</h2>
              <p className="muted">Trung bình số đo cảm biến theo giờ trong kỳ; giờ không có số đo bị bỏ trống.</p>
              <Bars data={fillHour} unit="% mức đầy" ariaLabel="Mức đầy trung bình theo giờ" decimals={1} /></div>
            <div className="card"><h2>Thùng đầy nhanh nhất (top 10)</h2>
              <p className="muted">Tính tại thời điểm xem.</p>
              {s.top_fast.length === 0 ? <p className="muted">Chưa đủ dữ liệu để tính tốc độ đầy.</p> : (
                <ol>{s.top_fast.slice(0, 10).map((b) => (
                  <li key={b.bin_id}><Link href={`/b/${b.code}`}>{b.name} ({b.code})</Link>: {nf(b.rate_pct_h)}% mỗi giờ</li>
                ))}</ol>
              )}</div>
            <div className="card"><h2>Phân bố trạng thái thùng</h2>
              <p className="muted">Tại thời điểm xem, không phụ thuộc kỳ đã chọn.</p>
              <Bars data={states} unit="thùng" ariaLabel="Số thùng theo trạng thái" layout="horizontal" /></div>
          </div>
        </>
      )}
      {customReady && <HeatMapCard heat={heat.data} source={filters.source} />}
      {heat.error && <p role="alert" style={{ color: 'var(--danger)' }}>{heat.error}</p>}
    </>
  );
}

export default function Page() {
  return (
    <Shell adminOnly>
      <Suspense fallback={<p className="muted">Đang tải…</p>}><Reports /></Suspense>
    </Shell>
  );
}
