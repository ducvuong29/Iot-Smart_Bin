'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Bin, Role, Source, SourceFilter, State } from './api-types.mts';

// Kiểu dùng chung với backend nằm ở api-types.mts; re-export để trang chỉ cần import từ '@/lib/api'
export type * from './api-types.mts';
export type Place = { lat: number; lng: number; label: string; binId?: number };
export type RoutePlan = {
  order: number[]; exact: boolean; distance_m: number; duration_s: number;
  legs: { distance_m: number; duration_s: number }[]; path: [number, number][];
};
export type Alert = {
  id: number; bin_id: number; bin_code: string; bin_name: string; type: string; created_at: string;
  resolved_at: string | null; resolved_by_name: string | null; detail: string | null;
  source: Source; area_id: number | null;
};
export type User = { id: number; name: string; role: Role };

export type DropPoint = { name: string; lat: number; lng: number };
export type CollectionTask = {
  id: number; bin_id: number; bin_name: string; bin_code: string; source: Bin['source'];
  status: 'OFFERED' | 'CLAIMED' | 'REVIEW' | 'COLLECTOR' | 'APPROVED' | 'COLLECTED' | 'CANCELLED';
  offer_until: string; submitted_at: string | null; review_note: string | null;
  student_name: string | null; drop_point: DropPoint | null; lat: number | null; lng: number | null;
};
export type CollectionInbox = {
  tasks: CollectionTask[]; approved: number; dropPoint: DropPoint | null; dropPoints: (DropPoint & { id: number })[]; canClaim: boolean;
};

export const ROLE_LABEL: Record<User['role'], string> = {
  ADMIN: 'Quản trị', COLLECTOR: 'Nhân viên thu gom', STUDENT: 'Sinh viên',
};

export const homeFor = (role: User['role']) => role === 'ADMIN' ? '/' : role === 'STUDENT' ? '/tasks' : '/collector';

// Trạng thái luôn có chữ và ký hiệu, không chỉ dựa vào màu
export const STATE_ICON: Record<State, string> = { FULL: '▲', WARN: '◆', NORMAL: '●', UNKNOWN: '?', OFFLINE: '✕' };
export const SOURCE_LABEL: Record<Source, string> = { REAL: 'Thật', SIMULATED: 'Mô phỏng' };
export const SOURCE_FILTER_LABEL: Record<SourceFilter, string> = { real: 'Thật', sim: 'Mô phỏng', both: 'Cả hai' };
export const STATE_LABEL: Record<State, string> = {
  FULL: 'Đầy', WARN: 'Sắp đầy', NORMAL: 'Bình thường', UNKNOWN: 'Chưa có dữ liệu', OFFLINE: 'Mất kết nối',
};
export const ALERT_LABEL: Record<string, string> = {
  WARN: 'Sắp đầy', FULL: 'Đầy', OFFLINE: 'Mất kết nối', SENSOR_FAULT: 'Cảm biến bất thường', DROP: 'Giảm bất thường',
};
export const METHOD_LABEL: Record<string, string> = {
  AUTO_DETECT: 'Tự phát hiện', BUTTON: 'Nút trên thùng', MANUAL: 'Xác nhận trên web',
};

export const getUser = (): User | null => {
  try { return JSON.parse(localStorage.getItem('user') ?? 'null'); } catch { return null; }
};

// Trang thông tin một thùng: sinh viên chỉ được vào trang công khai /b/{mã}, vai trò khác vào /bins/{id}
export const binHref = (b: { id: number; code: string }) =>
  getUser()?.role === 'STUDENT' ? `/b/${encodeURIComponent(b.code)}` : `/bins/${b.id}`;

export function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  location.href = '/login';
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch('/api' + path, {
    ...rest,
    headers: {
      ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${localStorage.getItem('token') ?? ''}`,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && path !== '/auth/login') logout();
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Lỗi ${res.status}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

// Kênh WebSocket dùng chung: backend báo "có thay đổi", trang tự tải lại dữ liệu
type Listener = (msg: any) => void;
const listeners = new Set<Listener>();
let socket: WebSocket | null = null;

function connectSocket() {
  const port = process.env.NEXT_PUBLIC_BACKEND_PORT ?? '4000';
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:${port}/ws`);
  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    listeners.forEach((l) => l(msg));
  };
  socket.onclose = () => {
    socket = null;
    setTimeout(() => { if (listeners.size) connectSocket(); }, 3000);
  };
}

export function useSocket(listener: Listener) {
  const ref = useRef(listener);
  ref.current = listener;
  useEffect(() => {
    const l: Listener = (m) => ref.current(m);
    listeners.add(l);
    if (!socket) connectSocket();
    return () => { listeners.delete(l); };
  }, []);
}

// Tải dữ liệu và tự làm mới khi có thay đổi (WebSocket), dự phòng 30 s/lần
// opts.socket=false: không tải lại khi có bản tin WebSocket; opts.poll=false: không tải lại định kỳ 30 giây
// Gộp các lần đọc cùng đường dẫn đang chạy đồng thời (Shell và trang cùng cần một dữ liệu, socket báo nhiều lần liền nhau)
const inflight = new Map<string, Promise<unknown>>();
function sharedGet<T>(path: string): Promise<T> {
  let p = inflight.get(path);
  if (!p) {
    p = api<T>(path).finally(() => inflight.delete(path));
    inflight.set(path, p);
  }
  return p as Promise<T>;
}

export function useLive<T>(path: string | null, eventType?: string, opts?: { socket?: boolean; poll?: boolean }) {
  const socket = opts?.socket ?? true;
  const poll = opts?.poll ?? true;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    try {
      const res = await sharedGet<T>(path);
      if (id !== seq.current) return;
      setData(res);
      setError('');
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    load();
    const id = poll ? setInterval(load, 30_000) : undefined;
    return () => { clearInterval(id); clearTimeout(timer.current); };
  }, [load, poll]);
  useSocket((msg) => {
    if (!socket || !path || (eventType ? msg.type !== eventType : msg.type === 'reply')) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 300);
  });
  return { data, error, reload: load };
}

export const fmtTime = (v: string | number | null) =>
  v === null ? '—' : new Date(v).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export function fmtAgo(v: string | null) {
  if (!v) return '—';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return `${Math.max(s, 0)} giây trước`;
  if (s < 3600) return `${Math.round(s / 60)} phút trước`;
  if (s < 86400) return `${Math.round(s / 3600)} giờ trước`;
  return fmtTime(v);
}

export function fmtEta(bin: Bin) {
  if (bin.state === 'FULL') return 'Đã đầy';
  if (bin.eta === null) return '—';
  const h = (bin.eta - Date.now()) / 3_600_000;
  return h < 1 ? `~${Math.max(1, Math.round(h * 60))} phút` : h < 48 ? `~${h.toFixed(1)} giờ` : fmtTime(bin.eta);
}

export const fmtPct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`);

// Mức đầy: chưa có số đo hoặc đang chờ số đo mới sau khi thu gom thì không hiện 0% giả
export const fmtFill = (bin: Pick<Bin, 'fill_pct' | 'awaiting_reading'>) =>
  bin.awaiting_reading ? 'Chờ số đo mới' : fmtPct(bin.fill_pct);

export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

export function fmtDuration(s: number) {
  const min = Math.round(s / 60);
  return min < 60 ? `${Math.max(min, 1)} phút` : `${Math.floor(min / 60)} giờ ${min % 60} phút`;
}

export const fmtDate = (v: string | number | null) =>
  v === null ? '—' : new Date(v).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
