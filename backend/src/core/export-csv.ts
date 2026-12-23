// Xuất nhật ký thu gom: tên cột, nhãn tiếng Việt, ghi CSV. Thuần, không CSDL.
import type { CollectionRow } from '../../../web/lib/api-types.mts';

export type Cell = string | number | null;

export const verifyLabel = (v: CollectionRow['verification']) => (v === 'VERIFIED' ? 'Đã xác minh' : 'Chờ xác minh');
export const sourceLabel = (s: CollectionRow['source']) => (s === 'REAL' ? 'Thật' : 'Mô phỏng');
export const methodLabel = (m: string) =>
  m === 'AUTO_DETECT' ? 'Tự phát hiện' : m === 'BUTTON' ? 'Nút trên thùng' : m === 'MANUAL' ? 'Xác nhận tay' : m;
export const snapshotLabel = (s: CollectionRow['snapshot']) => (s === 'RECORDED' ? 'Đã lưu' : 'Bản ghi cũ thiếu dữ liệu');
// Tự phát hiện chưa có bằng chứng người làm: không bao giờ gán tên
export const actorLabel = (r: Pick<CollectionRow, 'actor_name'>) => r.actor_name ?? 'Tự động (chưa có người xác nhận)';

export const exportColumns = [
  'ID', 'Thời điểm (giờ VN)', 'Thời điểm (UTC ISO)', 'Mã thùng', 'Tên thùng', 'Khu vực (lúc thu)', 'Địa chỉ (lúc thu)',
  'Vĩ độ', 'Kinh độ', 'Nguồn', 'Phương thức', 'Các phương thức đã ghi nhận', 'Người thực hiện',
  'Mức trước (%)', 'Mức sau (%)', 'Xác minh', 'Dữ liệu vị trí',
];

// 23/12/2026 10:05:09 theo múi giờ tz
export function formatLocal(iso: string | Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}:${g('second')}`;
}

export function rowToCells(r: CollectionRow, tz: string): Cell[] {
  return [
    r.id, formatLocal(r.collected_at, tz), new Date(r.collected_at).toISOString(), r.bin_code, r.bin_name,
    r.area_name, r.address, r.lat, r.lng, sourceLabel(r.source), methodLabel(r.method),
    r.methods.map(methodLabel).join(', '), actorLabel(r), r.fill_before, r.fill_after,
    verifyLabel(r.verification), snapshotLabel(r.snapshot),
  ];
}

// Ô văn bản bắt đầu bằng = + - @ tab CR bị Excel coi là công thức: thêm dấu ' phía trước
export const guardFormula = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

function csvCell(c: Cell): string {
  if (c === null) return '';
  const s = typeof c === 'number' ? String(c) : guardFormula(c);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// UTF-8 BOM để Excel đọc đúng tiếng Việt, xuống dòng CRLF
export function toCsv(columns: string[], rows: Cell[][]): string {
  return '﻿' + [columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
