// Phản ánh sự cố (CAP-8): chuỗi trạng thái, quyền, thùng gần nhất. Hàm thuần, không đụng CSDL.
import type { IncidentStatus, IncidentType } from '../../../web/lib/api-types.mts';
import type { Role } from '../auth.ts';

export const INCIDENT_TYPES = ['FULL', 'DAMAGED', 'LID_BROKEN', 'ODOR', 'OVERFLOW', 'OTHER'] as const satisfies readonly IncidentType[];
// Thứ tự chuỗi: Mới -> Đã tiếp nhận -> Đang xử lý -> Hoàn thành
export const INCIDENT_CHAIN = ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'DONE'] as const satisfies readonly IncidentStatus[];

export type Actor = { role: Role; id: number };

// Chỉ được sang đúng bước kế tiếp (không lùi, không nhảy). Tiếp nhận: ADMIN/COLLECTOR; các bước sau: người phụ trách hoặc ADMIN.
export type TransitionDenial = 'ILLEGAL' | 'FORBIDDEN';
// ILLEGAL = bước không hợp lệ (409); FORBIDDEN = đúng bước nhưng sai người thực hiện (403)
export function transitionDenial(from: IncidentStatus, to: IncidentStatus, actor: Actor, assigneeId: number | null): TransitionDenial | null {
  if (INCIDENT_CHAIN.indexOf(to) !== INCIDENT_CHAIN.indexOf(from) + 1 || INCIDENT_CHAIN.indexOf(from) < 0) return 'ILLEGAL';
  if (actor.role === 'STUDENT') return 'FORBIDDEN';
  if (to === 'ACKNOWLEDGED') return null;
  return actor.role === 'ADMIN' || (assigneeId !== null && assigneeId === actor.id) ? null : 'FORBIDDEN';
}
export const canTransition = (from: IncidentStatus, to: IncidentStatus, actor: Actor, assigneeId: number | null): boolean =>
  transitionDenial(from, to, actor, assigneeId) === null;

// Người phụ trách sau bước chuyển. Khi tiếp nhận BẮT BUỘC có người: mặc định chính người thao tác; chỉ ADMIN được giao cho người khác
// (COLLECTOR giao cho người khác -> null = từ chối). Các bước sau giữ nguyên người phụ trách.
export function nextAssignee(to: IncidentStatus, actor: Actor, current: number | null, requested?: number | null): number | null {
  if (to !== 'ACKNOWLEDGED') return current;
  if (requested === undefined || requested === null || requested === actor.id) return actor.id;
  return actor.role === 'ADMIN' ? requested : null;
}

// Học sinh/sinh viên xem hồ sơ công khai và báo sự cố cho MỌI thùng đang hoạt động (CONTRACT mục 10, Amb.5)
export const studentCanSee = (bin: { status: string }) => bin.status === 'ACTIVE';

// Phản ánh: người báo chỉ thấy của mình; ADMIN/COLLECTOR thấy hết
export const canViewIncident = (user: Actor, reporterId: number) => user.role !== 'STUDENT' || user.id === reporterId;
// Ảnh: người báo, ADMIN, COLLECTOR (cùng quy tắc xem; tách tên để rõ ý định)
export const canViewIncidentPhoto = canViewIncident;

type Located = { id: number; lat: number | null; lng: number | null; state: string; status: string };
// Khoảng cách mặt cầu (m)
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Thùng còn chỗ gần nhất: ACTIVE, có toạ độ, trạng thái NORMAL hoặc WARN (bỏ FULL/OFFLINE/UNKNOWN)
export function nearestAvailable<T extends Located>(bins: T[], pos: { lat: number; lng: number }, limit: number): (T & { distance_m: number })[] {
  return bins
    .filter((b) => b.status === 'ACTIVE' && b.lat !== null && b.lng !== null && (b.state === 'NORMAL' || b.state === 'WARN'))
    .map((b) => ({ ...b, distance_m: Math.round(distanceM(pos, { lat: b.lat!, lng: b.lng! })) }))
    .sort((x, y) => x.distance_m - y.distance_m || x.id - y.id)
    .slice(0, limit);
}

// Tra cứu theo mã QR: mã bất biến nên đổi tên không làm hỏng mã. Quét mã KHÔNG cấp thêm quyền (route chỉ đọc).
type LookupDeps<B extends { status: string }> = { findByCode(code: string): Promise<B | undefined> };
export async function resolveLookup<B extends { status: string }>(
  code: string, role: Role, deps: LookupDeps<B>,
): Promise<{ status: 200; bin: B } | { status: 400 | 404; error: string }> {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) return { status: 400, error: 'Mã thùng không hợp lệ' };
  const bin = await deps.findByCode(code);
  // Không lộ sự tồn tại của thùng ẩn với sinh viên
  if (!bin || (role === 'STUDENT' && !studentCanSee(bin))) return { status: 404, error: 'Không tìm thấy thùng' };
  return { status: 200, bin };
}
