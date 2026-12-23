'use client';
import Link from 'next/link';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Bin, type Depot, SOURCE_LABEL, STATE_ICON, STATE_LABEL, type State, useLive } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { matchBin } from '@/lib/search.mts';
import { BinMap } from './BinMap';
import { FillGauge } from './Shell';

export type BinExplorerProps = {
  mode: 'view' | 'select';
  selected?: number[];
  onSelectionChange?: (ids: number[]) => void;
  extraMapProps?: Partial<ComponentProps<typeof BinMap>>;
  maxSelect?: number;                 // mặc định 98 (giới hạn của /route)
  stateFilter?: State | 'needs' | null; // 'needs' = FULL hoặc WARN
  onStateFilterChange?: (s: State | 'needs' | null) => void; // trang cha muốn biết khi người dùng đổi chip
  focus?: { id: number; nonce: number } | null; // yêu cầu từ ngoài (cảnh báo, danh sách ưu tiên): bay tới thùng và mở thông tin
};

type StateChip = State | 'needs' | null;
const CHIPS: { value: StateChip; label: string }[] = [
  { value: null, label: 'Tất cả' }, { value: 'needs', label: 'Cần thu gom' }, { value: 'FULL', label: `${STATE_ICON.FULL} Đầy` },
  { value: 'WARN', label: `${STATE_ICON.WARN} Sắp đầy` }, { value: 'NORMAL', label: `${STATE_ICON.NORMAL} Bình thường` },
  { value: 'OFFLINE', label: `${STATE_ICON.OFFLINE} Mất kết nối` }, { value: 'UNKNOWN', label: `${STATE_ICON.UNKNOWN} Chưa có dữ liệu` },
];
const PAGE = 100;
const hasPos = (b: Bin) => b.lat !== null && b.lng !== null;
const passes = (b: Bin, f: StateChip) => f === null || (f === 'needs' ? b.state === 'FULL' || b.state === 'WARN' : b.state === f);

// Tìm kiếm, danh sách và bản đồ trên cùng một tập dữ liệu (bộ lọc khu vực/nguồn lấy từ ngữ cảnh chung).
// Tìm kiếm chạy trên toàn bộ tập đã lọc, không phụ thuộc khung nhìn bản đồ. Điện thoại (< 800 px): bản đồ trước, danh sách trong ngăn kéo.
export function BinExplorer({
  mode, selected, onSelectionChange, extraMapProps, maxSelect = 98, stateFilter = null, onStateFilterChange, focus = null,
}: BinExplorerProps) {
  const { query } = useFilters();
  const { data, error } = useLive<Bin[]>(`/bins?${query}`);
  const { data: depotData } = useLive<Depot[]>('/depots');
  const [showDepots, setShowDepots] = useState(true);
  const [chip, setChip] = useState<StateChip>(stateFilter);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);       // ngăn kéo danh sách trên điện thoại
  const [limit, setLimit] = useState(PAGE);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [marked, setMarked] = useState<number | null>(null); // thùng vừa bấm trên bản đồ: tô hàng tương ứng trong danh sách
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastAuto = useRef('');

  useEffect(() => setChip(stateFilter), [stateFilter]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const all = useMemo(() => data ?? [], [data]);
  const byState = useMemo(() => all.filter((b) => passes(b, chip)), [all, chip]);
  const located = useMemo(() => byState.filter(hasPos), [byState]);
  const listed = useMemo(() => byState.filter((b) => matchBin(b, search)), [byState, search]);
  const missing = useMemo(() => listed.filter((b) => !hasPos(b)), [listed]);
  const rows = useMemo(() => listed.filter(hasPos), [listed]);

  // Bấm ghim trên bản đồ: tô và cuộn tới hàng trong danh sách (mở rộng danh sách nếu hàng nằm ngoài trang hiện tại)
  const onMarkerClick = (id: number) => {
    const at = rows.findIndex((b) => b.id === id);
    if (at < 0) return;
    setMarked(id);
    if (at >= limit) setLimit(at + 1);
  };
  useEffect(() => {
    if (marked !== null) document.getElementById(`bx-row-${marked}`)?.scrollIntoView({ block: 'nearest' });
  }, [marked, limit]);

  const changeChip = (v: StateChip) => {
    setChip(v);
    setLimit(PAGE);
    onStateFilterChange?.(v);
  };

  // Bay tới thùng: đặt lại highlight về null trước để chọn lại cùng thùng vẫn bay lần nữa
  const flyTo = useCallback((id: number) => {
    const b = all.find((x) => x.id === id);
    if (!b || !hasPos(b)) return;
    if (!passes(b, chip)) changeChip(null); // thùng đang bị chip ẩn: bỏ chip để ghim hiện ra
    setHighlight(null);
    setOpen(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHighlight(id), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, chip]);

  useEffect(() => { if (focus) flyTo(focus.id); }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chỉ còn đúng một kết quả có vị trí: bay thẳng tới đó (một lần cho mỗi truy vấn)
  useEffect(() => {
    const q = search.trim();
    if (!q) { lastAuto.current = ''; return; }
    if (rows.length === 1 && lastAuto.current !== `${q}|${rows[0].id}`) {
      lastAuto.current = `${q}|${rows[0].id}`;
      flyTo(rows[0].id);
    }
  }, [search, rows, flyTo]);

  const toggle = mode === 'select' && onSelectionChange
    ? (id: number) => {
        const cur = selected ?? [];
        onSelectionChange(cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < maxSelect ? [...cur, id] : cur);
      }
    : undefined;

  return (
    <div className="bx">
      <style>{CSS}</style>
      <section className={`bx-panel${open ? ' open' : ''}`} aria-label="Danh sách thùng rác">
        <div className="bx-head">
          <input type="search" value={search} placeholder="Tìm theo mã, tên, địa chỉ, tòa nhà" aria-label="Tìm thùng rác"
            onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && rows[0]) flyTo(rows[0].id); }} />
          <div className="bx-chips" role="group" aria-label="Lọc theo trạng thái">
            {CHIPS.map((c) => (
              <button key={String(c.value)} type="button" aria-pressed={chip === c.value} onClick={() => changeChip(c.value)}>{c.label}</button>
            ))}
          </div>
          {error && <div className="error" role="alert">{error}</div>}
          <div className="muted bx-count" role="status">
            {rows.length} thùng có vị trí{data === null ? ' · đang tải' : ''}
            {mode === 'select' && <> · đã chọn <b>{selected?.length ?? 0}</b></>}
          </div>
          {mode === 'select' && (selected?.length ?? 0) >= maxSelect && (
            <div className="muted" role="status"><b>Tối đa {maxSelect} thùng cho một tuyến, bỏ bớt trước khi chọn thêm</b></div>
          )}
        </div>
        <div className="bx-scroll">
          <ul className="bx-list">
            {rows.slice(0, limit).map((b) => {
              const on = selected?.includes(b.id) ?? false;
              const addr = [b.address, b.area_name].filter(Boolean).join(' · ');
              return (
                <li key={b.id} id={`bx-row-${b.id}`} className={`${highlight === b.id || marked === b.id ? 'hl' : ''}${on ? ' sel' : ''}`}>
                  {toggle && (
                    <input type="checkbox" checked={on} onChange={() => toggle(b.id)} aria-label={`Chọn ${b.name} (${b.code}) cho tuyến`}
                      disabled={!on && (selected?.length ?? 0) >= maxSelect} />
                  )}
                  <button type="button" className="bx-row" onClick={() => flyTo(b.id)} aria-label={`Xem ${b.name} trên bản đồ`}>
                    <b className="bx-name">{b.name}</b>
                    <span className="bx-meta">
                      <span className={`badge s-${b.state}`}><span aria-hidden="true">{STATE_ICON[b.state]}</span> {STATE_LABEL[b.state]}</span>
                      <FillGauge bin={b} />
                      <span className="muted">{b.code}{b.source === 'SIMULATED' ? ` · ${SOURCE_LABEL.SIMULATED}` : ''}</span>
                    </span>
                    {addr && <span className="muted bx-addr" title={addr}>{addr}</span>}
                  </button>
                  <Link href={`/bins/${b.id}`} className="bx-link">Chi tiết</Link>
                </li>
              );
            })}
          </ul>
          {rows.length > limit && <button type="button" className="bx-more" onClick={() => setLimit(limit + PAGE)}>Hiện thêm ({rows.length - limit})</button>}
          {!rows.length && data !== null && <p className="muted">Không có thùng nào khớp</p>}
          {missing.length > 0 && (
            <div className="bx-missing">
              <h3>Thiếu vị trí ({missing.length})</h3>
              <p className="muted">Chưa có toạ độ nên không hiện trên bản đồ và không đưa vào tuyến được. Cập nhật ở <Link href="/admin">Quản trị</Link>.</p>
              <ul>
                {missing.map((b) => (
                  <li key={b.id}>
                    <span><Link className="name-link" href={`/bins/${b.id}`}>{b.name}</Link> <span className="muted">{b.code} · {STATE_LABEL[b.state]}</span></span>
                    <Link href="/admin" className="bx-link">Đặt vị trí</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
      <div className="bx-map">
        <button type="button" className="bx-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Ẩn danh sách' : `Danh sách (${listed.length})`}
        </button>
        <BinMap bins={located} depots={showDepots ? depotData : null} height={MAP_H} selectedIds={selected} onToggleSelect={toggle}
          highlightId={highlight} onMarkerClick={onMarkerClick}
          controls={<label className="check"><input type="checkbox" checked={showDepots} onChange={(e) => setShowDepots(e.target.checked)} />Hiện điểm tập kết</label>}
          {...extraMapProps} />
      </div>
    </div>
  );
}

const MAP_H = 'clamp(420px, 68vh, 760px)';
// Cột danh sách cao bằng hàng nút + bản đồ: ô tìm và chip đứng yên, chỉ danh sách cuộn
const CSS = `
.bx { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: 16px; align-items: start; }
.bx-panel { display: flex; flex-direction: column; height: calc(${MAP_H} + 48px); min-height: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.bx-head { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-bottom: 1px solid var(--line); background: #f8f9f9; }
.bx-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.bx-chips button { padding: 4px 12px; min-height: 32px; border-radius: 999px; font-size: 13px; }
.bx-chips button[aria-pressed="true"] { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 600; }
.bx-count { font-size: 12px; }
.bx-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; }
.bx-list, .bx-missing ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.bx-list li { display: flex; align-items: center; gap: 8px; border: 1px solid transparent; border-radius: 4px; padding: 0 8px; transition: background-color .12s; }
.bx-list li:hover { background: #f4f6f5; }
.bx-list li.sel { border-color: var(--primary); background: #e8f3ee; }
.bx-list li.hl { border-color: var(--focus); background: #eef4fc; }
.bx-row { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: 4px; text-align: left; background: none; border: 0; border-radius: 4px; padding: 8px 0; min-height: 44px; }
.bx-name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bx-meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
.bx-meta .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bx-addr { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.bx-link { font-size: 13px; white-space: nowrap; }
.bx-more { width: 100%; margin-top: 8px; }
.bx-missing { margin-top: 8px; padding: 8px; border-top: 1px solid var(--line); }
.bx-missing h3 { font-size: 14px; margin: 0 0 4px; }
.bx-missing p { margin: 0 0 8px; }
.bx-missing li { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 14px; }
.bx-toggle { display: none; width: 100%; margin-bottom: 8px; }
@media (max-width: 1000px) { .bx { grid-template-columns: 290px minmax(0, 1fr); } }
@media (max-width: 800px) {
  .bx { display: flex; flex-direction: column-reverse; gap: 8px; }
  .bx-panel { display: none; width: 100%; height: auto; max-height: 60vh; }
  .bx-panel.open { display: flex; }
  .bx-toggle { display: block; }
  .bx-map { width: 100%; }
}
`;
