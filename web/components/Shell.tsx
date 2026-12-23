'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import {
  type Bin, type CollectionInbox, fmtFill, getUser, homeFor, logout, ROLE_LABEL, type Role, SOURCE_LABEL, type Source, type State,
  STATE_ICON, STATE_LABEL, useLive, type User,
} from '@/lib/api';
import { AppFilterProvider } from '@/lib/filters';

// Trang mỗi vai trò không được vào (sinh viên: chỉ /tasks và /b/*)
const canOpen = (role: Role, path: string) => {
  if (role === 'STUDENT') return path === '/tasks' || path.startsWith('/b/');
  if (role === 'COLLECTOR') return !(path === '/' || ['/admin', '/history', '/reports'].some((p) => path === p || path.startsWith(`${p}/`)));
  return true;
};

const NAV: { href: string; label: string; roles: Role[] }[] = [
  { href: '/', label: 'Tổng quan', roles: ['ADMIN'] },
  { href: '/collector', label: 'Điều phối', roles: ['ADMIN', 'COLLECTOR'] },
  { href: '/trips', label: 'Chuyến thu gom', roles: ['ADMIN', 'COLLECTOR'] },
  { href: '/alerts', label: 'Cảnh báo', roles: ['ADMIN', 'COLLECTOR'] },
  { href: '/tasks', label: 'Nhiệm vụ', roles: ['ADMIN', 'COLLECTOR', 'STUDENT'] },
  { href: '/history', label: 'Nhật ký thu gom', roles: ['ADMIN'] },
  { href: '/reports', label: 'Thống kê', roles: ['ADMIN'] },
  { href: '/admin', label: 'Quản trị', roles: ['ADMIN'] },
];

// Khung trang: thanh điều hướng bên trái (máy tính) / ngăn kéo (điện thoại) + chặn trang khi chưa đăng nhập
export function Shell({ children, adminOnly = false }: { children: ReactNode; adminOnly?: boolean }) {
  const [user, setUser] = useState<User | null>(null);
  const [menu, setMenu] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const { data: inbox } = useLive<CollectionInbox>(user ? '/collection-tasks' : null, 'collection_tasks_changed');
  useEffect(() => {
    const u = getUser();
    if (!u || !localStorage.getItem('token')) router.replace(`/login?next=${encodeURIComponent(path + location.search)}`);
    else if ((adminOnly && u.role !== 'ADMIN') || !canOpen(u.role, path)) {
      setUser(null);
      router.replace(homeFor(u.role));
    }
    else setUser(u);
  }, [router, adminOnly, path]);
  useEffect(() => setMenu(false), [path]);
  if (!user) return null;
  const newTasks = inbox?.tasks.filter((t) =>
    t.status === (user.role === 'STUDENT' ? 'OFFERED' : user.role === 'ADMIN' ? 'REVIEW' : 'COLLECTOR')).length ?? 0;
  const links = NAV.filter((l) => l.roles.includes(user.role));
  return (
    <AppFilterProvider>
      <div className={`app${menu ? ' menu-open' : ''}`}>
        <header className="mobilebar">
          <button type="button" className="menu-btn" aria-expanded={menu} aria-controls="sidenav" onClick={() => setMenu(!menu)}>
            {menu ? 'Đóng' : 'Menu'}
          </button>
          <strong>Smart Bin</strong>
        </header>
        <aside className="sidenav" id="sidenav">
          <strong className="brand">Smart Bin</strong>
          <nav aria-label="Điều hướng chính">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={path === l.href ? 'page' : undefined} className={path === l.href ? 'active' : ''}>
                {l.label}{l.href === '/tasks' && newTasks > 0 && ' '}{l.href === '/tasks' && <span className="task-nav-count" aria-live="polite">{newTasks > 0 ? `${newTasks} mới` : ''}</span>}
              </Link>
            ))}
          </nav>
          <div className="who">
            <span>{user.name}</span>
            <span className="muted-on-dark">{ROLE_LABEL[user.role]}</span>
            <button className="link" onClick={logout}>Đăng xuất</button>
          </div>
        </aside>
        {menu && <div className="scrim" onClick={() => setMenu(false)} aria-hidden="true" />}
        <main><div className="page">{children}</div></main>
      </div>
    </AppFilterProvider>
  );
}

export const StateBadge = ({ state }: { state: State }) => (
  <span className={`badge s-${state}`}><span aria-hidden="true">{STATE_ICON[state]}</span> {STATE_LABEL[state]}</span>
);

// Trạng thái chờ: "Chờ xác minh" (lượt thu chưa có số đo sau) và "Chờ số đo mới" (vừa thu, chưa có số đo)
export const PendingBadge = ({ kind }: { kind: 'verify' | 'reading' }) => (
  <span className="badge s-PENDING"><span className="dot hollow" aria-hidden="true" />{kind === 'verify' ? 'Chờ xác minh' : 'Chờ số đo mới'}</span>
);

export const SourceBadge = ({ source }: { source: Source }) => (
  <span className={`badge src-${source}`}>{SOURCE_LABEL[source]}</span>
);

// Thước mức đầy: thanh màu theo ngưỡng + số %. compact: 56×6 px cho hàng danh sách
export function FillBar({ fill, warn, full, compact = false }: { fill: number | null; warn: number; full: number; compact?: boolean }) {
  const level = fill === null ? 'UNKNOWN' : fill >= full ? 'FULL' : fill >= warn ? 'WARN' : 'NORMAL';
  const text = fill === null ? '—' : `${Math.round(fill)}%`;
  return (
    <span className={`fillbar${compact ? ' compact' : ''}`} title={fill === null ? 'Chưa có dữ liệu' : `Mức đầy ${text}`}>
      <span className="track" aria-hidden="true"><span className={`fill s-${level}`} style={{ width: `${Math.min(100, Math.max(0, fill ?? 0))}%` }} /></span>
      <span className="pct">{text}</span>
    </span>
  );
}

// Mức đầy của một thùng trong danh sách: thước nhỏ, hoặc chữ "Chờ số đo mới" khi vừa thu gom
export const FillGauge = ({ bin }: { bin: Pick<Bin, 'fill_pct' | 'awaiting_reading' | 'warn_pct' | 'full_pct'> }) => (
  bin.awaiting_reading ? <span className="muted">{fmtFill(bin)}</span> : <FillBar fill={bin.fill_pct} warn={bin.warn_pct} full={bin.full_pct} compact />
);
