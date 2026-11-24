import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

export type Doc = {
  id: string;
  title: string;
  category: string;
  filename: string;
  status: string;
  version: number;
  accessRoles: string[];
  pageCount: number | null;
  chunkCount: number | null;
  piiCount: number | null;
  piiSummary: Record<string, number> | null;
  error: string | null;
  createdAt: string;
};

/** Daftar dan upload dokumen (starter code). Daftar diperbarui otomatis selama ada dokumen yang diproses. */
export function DocumentsPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState({ title: "", category: "sop", accessRoles: "admin,editor,user" });
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => api<Doc[]>("/api/documents").then(setDocs).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    const files = fileRef.current?.files;
    if (!files?.length) return;
    setBusy(true);
    setError("");
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file);
      if (meta.title && files.length === 1) fd.append("title", meta.title);
      fd.append("category", meta.category);
      fd.append("accessRoles", meta.accessRoles);
      try {
        await api("/api/documents", { method: "POST", body: fd });
      } catch (err) {
        setError(`${file.name}: ${(err as Error).message}`);
      }
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    load();
  };

  const reprocess = (id: string) => api(`/api/documents/${id}/reprocess`, { method: "POST" }).then(load).catch((e) => setError(e.message));
  const remove = async (id: string) => {
    if (!confirm("Hapus dokumen beserta chunk-nya?")) return;
    await api(`/api/documents/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <>
      <h1>Dokumen</h1>
      <form className="card row" onSubmit={upload}>
        <input type="file" ref={fileRef} multiple accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg" />
        <input placeholder="Judul (opsional)" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
        <select value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
          <option value="sop">SOP</option>
          <option value="kebijakan">Kebijakan</option>
          <option value="produk">Produk</option>
          <option value="memo">Memo</option>
          <option value="umum">Umum</option>
        </select>
        <select value={meta.accessRoles} onChange={(e) => setMeta({ ...meta, accessRoles: e.target.value })}>
          <option value="admin,editor,user">Semua role</option>
          <option value="admin,editor">Admin & editor saja</option>
          <option value="admin">Admin saja</option>
        </select>
        <button disabled={busy}>{busy ? "Mengunggah..." : "Upload"}</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Judul</th>
            <th>Kategori</th>
            <th>Akses</th>
            <th>Status</th>
            <th>Hal.</th>
            <th>Chunk</th>
            <th>PII</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>
                <Link to={`/documents/${d.id}`}>{d.title}</Link>
                <div className="muted small">
                  {d.filename} · v{d.version}
                </div>
                {d.error && <div className="error small">{d.error}</div>}
              </td>
              <td>{d.category}</td>
              <td className="small">{d.accessRoles.join(", ")}</td>
              <td>
                <span className={`badge ${d.status}`}>{d.status}</span>
              </td>
              <td>{d.pageCount ?? "-"}</td>
              <td>{d.chunkCount ?? "-"}</td>
              <td>{d.piiCount ?? "-"}</td>
              <td className="row">
                <button className="secondary" onClick={() => reprocess(d.id)}>
                  Proses ulang
                </button>
                <button className="danger" onClick={() => remove(d.id)}>
                  Hapus
                </button>
              </td>
            </tr>
          ))}
          {docs.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">
                Belum ada dokumen. Upload file dari folder sample-docs/.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
