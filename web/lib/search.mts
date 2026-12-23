// Tìm kiếm thùng ở phía trình duyệt: không phân biệt hoa/thường và dấu tiếng Việt. Không phụ thuộc khung nhìn bản đồ.
import type { Bin } from './api-types.mts';

export const normalizeVi = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

export type Searchable = Pick<Bin, 'code' | 'name' | 'address' | 'location_note' | 'area_name'>;

// Mọi từ trong truy vấn phải xuất hiện ở một trong các trường (mã, tên, địa chỉ, ghi chú vị trí, khu vực)
export function matchBin(bin: Searchable, q: string): boolean {
  const tokens = normalizeVi(q).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const hay = normalizeVi([bin.code, bin.name, bin.address, bin.location_note, bin.area_name].filter(Boolean).join(' '));
  return tokens.every((t) => hay.includes(t));
}
