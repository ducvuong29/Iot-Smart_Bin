'use client';
import { useState } from 'react';
import Link from 'next/link';

// Xuất CSV/XLSX cần token nên tải bằng fetch rồi lưu blob; bản in là trang riêng với cùng bộ lọc.
export function ReportExport({ query }: { query: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  async function download(format: 'csv' | 'xlsx') {
    setBusy(format); setErr('');
    try {
      const res = await fetch(`/api/collections/export?${query}&format=${format}`, {
        headers: { authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Lỗi ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `thu-gom.${format}`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <div className="row">
      <button type="button" disabled={busy !== null} onClick={() => download('csv')}>{busy === 'csv' ? 'Đang xuất…' : 'Xuất CSV'}</button>
      <button type="button" disabled={busy !== null} onClick={() => download('xlsx')}>{busy === 'xlsx' ? 'Đang xuất…' : 'Xuất Excel'}</button>
      <Link className="btn" href={`/history/print?${query}`} target="_blank">In / Lưu PDF</Link>
      {err && <span role="alert" style={{ color: 'var(--danger)' }}>{err}</span>}
    </div>
  );
}
