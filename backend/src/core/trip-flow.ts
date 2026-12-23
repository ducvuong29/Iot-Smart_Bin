// Luồng chuyến đi (CAP-7, T09): các hàm thuần, không đụng CSDL/mạng. Route trips.ts chỉ nối I/O vào các hàm này.
import type { Unreachable } from './types.ts';

export type StopStatus = 'PENDING' | 'DONE' | 'SKIPPED' | 'INCIDENT';
export type TripStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type StopLike = { id: number; seq: number; bin_id: number; status: StopStatus };
export type TripLike = { status: TripStatus; assigned_to: number | null; created_by: number };
export type Actor = { id: number; role: 'ADMIN' | 'COLLECTOR' | 'STUDENT' };
export type Check = { ok: true } | { ok: false; status: number; error: string };

const bySeq = (a: { seq: number; id: number }, b: { seq: number; id: number }) => a.seq - b.seq || a.id - b.id;
const deny = (status: number, error: string): Check => ({ ok: false, status, error });

export const remainingStops = <T extends StopLike>(stops: T[]): T[] => stops.filter((s) => s.status === 'PENDING').sort(bySeq);

// Chuyến tự hoàn tất khi không còn điểm chờ; chuyến chưa có điểm nào hoặc đã kết thúc giữ nguyên trạng thái
export function nextTripStatus(status: TripStatus, stops: StopLike[]): TripStatus {
  if (status !== 'IN_PROGRESS' || stops.length === 0) return status;
  return stops.some((s) => s.status === 'PENDING') ? status : 'COMPLETED';
}

// Tính lại: điểm đã xong/bỏ qua/sự cố giữ nguyên seq; điểm còn chờ lấp các seq còn lại theo thứ tự mới.
// Điểm chờ mà bộ lập tuyến không xếp (ví dụ không tới được) xếp cuối theo thứ tự cũ: không điểm nào bị mất hay lặp.
export function applyRecompute<T extends StopLike>(oldStops: T[], newOrder: number[]): T[] {
  const pending = remainingStops(oldStops);
  const known = new Set(pending.map((s) => s.bin_id));
  const seen = new Set<number>();
  const wanted = newOrder.filter((id) => known.has(id) && !seen.has(id) && seen.add(id));
  const tail = pending.map((s) => s.bin_id).filter((id) => !seen.has(id));
  const slots = pending.map((s) => s.seq);
  const byBin = new Map(pending.map((s) => [s.bin_id, s]));
  const placed = [...wanted, ...tail].map((id, i) => ({ ...byBin.get(id)!, seq: slots[i] }));
  return [...oldStops.filter((s) => s.status !== 'PENDING'), ...placed].sort(bySeq);
}

export const canViewTrip = (trip: TripLike, user: Actor) =>
  user.role === 'ADMIN' || (user.role === 'COLLECTOR' && (trip.assigned_to === user.id || trip.created_by === user.id));

// Thao tác trên điểm dừng: chỉ người được giao hoặc ADMIN; sinh viên không bao giờ
function canActOnTrip(trip: TripLike, user: Actor): Check {
  if (user.role === 'ADMIN') return { ok: true };
  if (user.role === 'COLLECTOR' && trip.assigned_to === user.id) return { ok: true };
  return deny(403, 'Chuyến này không được giao cho bạn');
}

export function canCompleteStop(trip: TripLike, stop: Pick<StopLike, 'status'>, user: Actor): Check {
  const who = canActOnTrip(trip, user);
  if (!who.ok) return who;
  if (trip.status !== 'IN_PROGRESS') return deny(409, 'Chuyến chưa bắt đầu hoặc đã kết thúc');
  if (stop.status !== 'PENDING') return deny(409, 'Điểm này đã được xử lý');
  return { ok: true };
}
export const canStartTrip = (trip: TripLike, user: Actor): Check => {
  const who = canActOnTrip(trip, user);
  if (!who.ok) return who;
  return trip.status === 'PLANNED' ? { ok: true } : deny(409, 'Chỉ bắt đầu được chuyến đang ở trạng thái đã lập');
};
export const canRecompute = (trip: TripLike, user: Actor): Check => {
  const who = canActOnTrip(trip, user);
  if (!who.ok) return who;
  return trip.status === 'IN_PROGRESS' || trip.status === 'PLANNED' ? { ok: true } : deny(409, 'Chuyến đã kết thúc');
};
export const canCancelTrip = (trip: TripLike, user: Actor): Check => {
  if (user.role !== 'ADMIN' && !(user.role === 'COLLECTOR' && trip.created_by === user.id)) return deny(403, 'Không đủ quyền huỷ chuyến');
  return trip.status === 'PLANNED' || trip.status === 'IN_PROGRESS' ? { ok: true } : deny(409, 'Chuyến đã kết thúc');
};

// Bỏ qua / báo sự cố bắt buộc có lý do 1..300 ký tự (sau khi cắt khoảng trắng)
export function validateReason(raw: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (!reason) return { ok: false, error: 'Cần nhập lý do' };
  if (reason.length > 300) return { ok: false, error: 'Lý do tối đa 300 ký tự' };
  return { ok: true, reason };
}

// Phân loại thùng được chọn: dùng được hay không (không bỏ lặng lẽ). Thứ tự `usable` theo thứ tự yêu cầu, đã khử trùng.
export type ClassifyBin = { id: number; code: string; name: string; status: string; lat: number | null; lng: number | null };
export function classifyStops<T extends ClassifyBin>(ids: number[], bins: T[]): { usable: T[]; unreachable: Unreachable[] } {
  const byId = new Map(bins.map((b) => [b.id, b]));
  const usable: T[] = [];
  const unreachable: Unreachable[] = [];
  for (const id of [...new Set(ids)]) {
    const b = byId.get(id);
    if (!b || b.status !== 'ACTIVE') unreachable.push({ bin_id: id, code: b?.code ?? null, name: b?.name ?? null, reason: 'NOT_AVAILABLE', message: 'Thùng không còn hoạt động hoặc không tồn tại' });
    else if (b.lat === null || b.lng === null) unreachable.push({ bin_id: id, code: b.code, name: b.name, reason: 'NO_COORDINATES', message: 'Thùng chưa có toạ độ' });
    else usable.push(b);
  }
  return { usable, unreachable };
}
