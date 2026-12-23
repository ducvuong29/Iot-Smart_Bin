'use client';
import { useEffect, useState } from 'react';

// path: đường ảnh thay thế (sinh viên dùng /lookup/... vì /bins/:id/photo chỉ dành cho quản trị và nhân viên)
// Ảnh thùng cần đăng nhập nên tải bằng fetch kèm token rồi hiển thị bằng object URL
export function ProfilePhoto({ binId, hasPhoto, alt, path }: { binId: number; hasPhoto: boolean; alt: string; path?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!hasPhoto) return;
    let url = '';
    let cancelled = false;
    fetch(`/api${path ?? `/bins/${binId}/photo`}`, { headers: { authorization: `Bearer ${localStorage.getItem('token') ?? ''}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && !cancelled) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [binId, hasPhoto, path]);
  if (!hasPhoto) return <p className="muted">Chưa có ảnh thùng.</p>;
  if (!src) return <p className="muted">Đang tải ảnh…</p>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} style={{ width: '100%', maxHeight: 280, objectFit: 'cover', borderRadius: 8 }} />;
}
