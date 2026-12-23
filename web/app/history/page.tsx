'use client';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { type CollectionList, type CollectionRow, useLive } from '@/lib/api';
import { HistoryDetail } from '@/components/HistoryDetail';
import { HistoryFilters } from '@/components/HistoryFilters';
import { downloadExport, useHistoryQuery } from '@/components/HistoryQuery';
import { HistoryTable } from '@/components/HistoryTable';
import { Pager } from '@/components/Pager';
import { Shell } from '@/components/Shell';

function History() {
  const { local, ready, valid, qs, fullQs, patch, area, source } = useHistoryQuery();
  const [picked, setPicked] = useState<CollectionRow | null>(null);
  const [msg, setMsg] = useState('');
  const paging = `page=${local.page}&page_size=${local.size}`;
  const { data, error } = useLive<CollectionList>(ready && valid ? `/collections?${qs}&${paging}` : null, undefined, { socket: false });

  // Trang vượt quá số trang hiện có (sau khi đổi bộ lọc) thì lùi về trang cuối
  const pages = data ? Math.max(1, Math.ceil(data.total / local.size)) : 1;
  useEffect(() => {
    if (data && local.page > pages) patch({ page: pages });
  }, [data, local.page, pages, patch]);

  const exportAs = async (f: 'csv' | 'xlsx') => {
    setMsg('');
    try { await downloadExport(qs, f); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <>
      <div className="page-head">
        <h1>Nhật ký thu gom</h1>
        <div className="row">
          <button type="button" disabled={!valid} onClick={() => exportAs('csv')}>Xuất CSV</button>
          <button type="button" disabled={!valid} onClick={() => exportAs('xlsx')}>Xuất Excel</button>
          <Link className="btn" href={`/history/print?${fullQs}`} aria-disabled={!valid}>In / Lưu PDF</Link>
        </div>
      </div>
      <HistoryFilters local={local} area={area} source={source} onChange={patch} />
      {(error || msg) && <p className="error" role="alert">{error || msg}</p>}
      <div className="row history-layout" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
        <div className="card" style={{ flex: '2 1 520px', minWidth: 0 }}>
          <p className="muted" aria-live="polite" style={{ marginTop: 0 }}>
            {data ? `${data.total} lượt thu gom, ${data.period.first_day} đến ${data.period.last_day} (giờ Việt Nam), mới nhất trước` : 'Đang tải…'}
          </p>
          <HistoryTable rows={data?.items ?? []} selectedId={picked?.id ?? null} onSelect={setPicked} />
          {data && data.items.some((r) => r.snapshot === 'LEGACY') && <p className="muted">* Bản ghi cũ thiếu dữ liệu vị trí lúc thu</p>}
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <label className="row">Số dòng
              <select style={{ width: 'auto' }} value={local.size} onChange={(e) => patch({ size: Number(e.target.value) })}>
                {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <Pager page={local.page} pageSize={local.size} total={data?.total ?? 0} onPage={(p) => patch({ page: p })} />
          </div>
        </div>
        {picked && <div className="history-detail" style={{ flex: '1 1 320px', minWidth: 0 }}><HistoryDetail row={picked} onClose={() => setPicked(null)} /></div>}
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Shell adminOnly>
      <Suspense fallback={<p className="muted">Đang tải…</p>}><History /></Suspense>
    </Shell>
  );
}
