'use client';
import { type FormEvent, useState } from 'react';
import { api, ROLE_LABEL, type User } from '@/lib/api';

export type UserRow = User & { email: string };

// Tài khoản và vai trò (quyền) hiện có; tạo tài khoản mới
export function AdminUsers({ users, onChanged }: { users: UserRow[]; onChanged: () => void }) {
  const [error, setError] = useState('');

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError('');
    try {
      await api('/users', { method: 'POST', json: Object.fromEntries(new FormData(form)) });
      form.reset();
      onChanged();
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="card">
      <h2>Tài khoản</h2>
      {error && <div className="error" role="alert">{error}</div>}
      <form className="form" onSubmit={save}>
        <label>Tên<input name="name" required /></label>
        <label>Email<input name="email" type="email" required autoComplete="off" /></label>
        <label>Mật khẩu (≥ 8 ký tự)<input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
        <label>Vai trò<select name="role"><option value="COLLECTOR">Nhân viên thu gom</option><option value="STUDENT">Sinh viên</option><option value="ADMIN">Quản trị</option></select></label>
        <button className="primary">Tạo tài khoản</button>
      </form>
      <div className="table-box" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>Tên</th><th>Email</th><th>Vai trò</th></tr></thead>
          <tbody>{users.map((u) => <tr key={u.id}><td className="w-name">{u.name}</td><td className="nowrap">{u.email}</td><td className="nowrap">{ROLE_LABEL[u.role]}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
