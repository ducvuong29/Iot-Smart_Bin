'use client';
import type { Bin, LookupBin } from '@/lib/api';
import { BinMap } from '@/components/BinMap';

// Bản đồ nhỏ một thùng; thùng chưa có toạ độ thì báo rõ thay vì vẽ bản đồ trống.
// LookupBin (sinh viên) thiếu vài trường của Bin nhưng BinMap chỉ cần id, tên, mã, vị trí, trạng thái và mức đầy.
// Chỉ căn bản đồ vào thùng, không tự mở popup: thông tin đã nằm ngay trên trang, popup sẽ che gần hết bản đồ nhỏ.
export function ProfileMap({ bin, height = 240 }: { bin: Bin | LookupBin; height?: number }) {
  if (bin.lat === null || bin.lng === null) return <p className="muted">Thùng này chưa có vị trí trên bản đồ.</p>;
  const d = 0.0015;
  return (
    <BinMap bins={[bin as Bin]} height={height}
      viewRequest={{ kind: 'bounds', nonce: bin.id, bounds: [[bin.lat - d, bin.lng - d], [bin.lat + d, bin.lng + d]] }} />
  );
}
