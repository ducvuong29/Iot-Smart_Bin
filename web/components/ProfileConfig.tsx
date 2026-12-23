'use client';
import Link from 'next/link';
import type { Bin, Role } from '@/lib/api';

// Cấu hình hiển thị theo quyền: quản trị xem đủ hiệu chuẩn/chu kỳ, nhân viên thu gom chỉ xem ngưỡng. Chỉnh sửa ở trang Quản trị.
export function ProfileConfig({ bin, role }: { bin: Bin; role: Role }) {
  if (role === 'STUDENT') return null;
  return (
    <div className="card">
      <h2>Cấu hình</h2>
      <dl>
        <dt>Ngưỡng</dt><dd>sắp đầy {bin.warn_pct}% · đầy {bin.full_pct}%</dd>
        {role === 'ADMIN' && (
          <>
            <dt>Hiệu chuẩn</dt><dd>rỗng {bin.height_cm} cm · đầy {bin.full_dist_cm} cm · sai số {bin.tolerance_cm} cm</dd>
            <dt>Chu kỳ</dt><dd>báo cáo {bin.period_s} giây · lấy mẫu {bin.sample_s} giây</dd>
            <dt>Phát hiện</dt><dd>đổi {bin.change_pct}% · nhảy {bin.jump_pct}% · xác nhận {bin.confirm_pct}% · giảm {bin.drop_pct}%</dd>
            <dt>Nguồn</dt><dd>{bin.source === 'REAL' ? 'Thùng thật (ESP32)' : 'Thùng mô phỏng'}</dd>
            <dt>Trạng thái</dt><dd>{bin.status === 'ACTIVE' ? 'Đang hoạt động' : 'Đã ẩn'}</dd>
          </>
        )}
      </dl>
      {role === 'ADMIN' && <p style={{ marginBottom: 0 }}><Link href="/admin">Chỉnh sửa trong Quản trị</Link></p>}
    </div>
  );
}
