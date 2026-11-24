import { useEffect, useState, type FormEvent } from "react";
import { api, type Role, type User } from "../api";

/** User management (starter code). */
export function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "user" as Role });
  const [error, setError] = useState("");

  const load = () => api<User[]>("/api/users").then(setUsers).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("/api/users", { method: "POST", body: JSON.stringify(form) });
      setForm({ name: "", email: "", password: "", role: "user" });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const update = async (id: string, body: Partial<User>) => {
    await api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }).catch((e) => setError(e.message));
    load();
  };
  const remove = async (id: string) => {
    if (!confirm("Hapus user ini?")) return;
    await api(`/api/users/${id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  };

  return (
    <>
      <h1>User Management</h1>
      <form className="card row" onSubmit={create}>
        <input placeholder="Nama" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input placeholder="Password (min 8)" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          <option value="user">user</option>
          <option value="editor">editor</option>
          <option value="admin">admin</option>
        </select>
        <button type="submit">Tambah</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Nama</th>
            <th>Email</th>
            <th>Role</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td>
              <td>{u.email}</td>
              <td>
                <select value={u.role} onChange={(e) => update(u.id, { role: e.target.value as Role })}>
                  <option value="user">user</option>
                  <option value="editor">editor</option>
                  <option value="admin">admin</option>
                </select>
              </td>
              <td>
                <button className="secondary" onClick={() => update(u.id, { status: !u.status })}>
                  {u.status ? "Aktif" : "Nonaktif"}
                </button>
              </td>
              <td>
                <button className="danger" onClick={() => remove(u.id)}>
                  Hapus
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
