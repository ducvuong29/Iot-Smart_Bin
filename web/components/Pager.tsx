'use client';

// Phân trang dùng chung (trang bắt đầu từ 1, khớp Paged<T> của backend)
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="pager" aria-label="Phân trang">
      <span className="muted">{total === 0 ? '0 kết quả' : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} / ${total}`}</span>
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Trước</button>
      <span aria-current="page">Trang {page}/{pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)}>Sau</button>
    </nav>
  );
}
