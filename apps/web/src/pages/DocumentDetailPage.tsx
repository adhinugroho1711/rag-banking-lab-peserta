import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import type { Doc } from "./DocumentsPage";

type Job = {
  id: string;
  stage: string;
  status: string;
  message: string | null;
  detail: Record<string, unknown> | null;
  durationMs: number | null;
};
type ChunkRow = { id: string; chunkIndex: number; content: string; tokenCount: number; metadata: Record<string, unknown>; embeddingModel: string | null };

/** Progres pipeline per tahap (polling tiap 1,5 detik selama dokumen masih diproses) + pratinjau chunk. */
export function DocumentDetailPage() {
  const { id } = useParams();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [chunks, setChunks] = useState<ChunkRow[]>([]);
  const [showChunks, setShowChunks] = useState(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await api<{ document: Doc; jobs: Job[] }>(`/api/documents/${id}/jobs`);
      if (stop) return;
      setDoc(r.document);
      setJobs(r.jobs);
      if (r.document.status === "queued" || r.document.status === "processing") setTimeout(tick, 1500);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [id]);

  useEffect(() => {
    if (showChunks) api<ChunkRow[]>(`/api/documents/${id}/chunks`).then(setChunks);
  }, [showChunks, id, doc?.status]);

  if (!doc) return <p className="muted">Memuat...</p>;
  const done = jobs.filter((j) => j.status === "done" || j.status === "skipped").length;

  return (
    <>
      <p>
        <Link to="/documents">&larr; Dokumen</Link>
      </p>
      <h1>{doc.title}</h1>
      <div className="card row">
        <span className={`badge ${doc.status}`}>{doc.status}</span>
        <span className="muted">
          {done}/{jobs.length} tahap · {doc.pageCount ?? "-"} halaman · {doc.chunkCount ?? "-"} chunk · {doc.piiCount ?? "-"} PII dihapus
        </span>
        {doc.piiSummary && <span className="small muted">{Object.entries(doc.piiSummary).map(([k, v]) => `${k}: ${v}`).join(", ")}</span>}
      </div>
      {jobs.length === 0 && <p className="muted">Belum ada job. Pastikan worker berjalan dan dokumen sudah dikirim ke antrean (Lab 2).</p>}
      <div className="stages">
        {jobs.map((j) => (
          <div className="stage" key={j.id}>
            <div className="name">{j.stage}</div>
            <span className={`badge ${j.status}`}>{j.status}</span>
            {j.durationMs != null && <span className="small muted"> {j.durationMs} ms</span>}
            {j.message && <p className="small">{j.message}</p>}
            {j.detail && (
              <details>
                <summary className="small">detail</summary>
                <pre>{JSON.stringify(j.detail, null, 2)}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
      {doc.error && <p className="error">{doc.error}</p>}
      <h2>
        <button className="secondary" onClick={() => setShowChunks(!showChunks)}>
          {showChunks ? "Sembunyikan chunk" : "Lihat chunk"}
        </button>
      </h2>
      {showChunks &&
        chunks.map((c) => (
          <div className="card" key={c.id}>
            <div className="small muted">
              #{c.chunkIndex} · hal. {String(c.metadata.page ?? "-")} · {String(c.metadata.section ?? "")} · ~{c.tokenCount} token ·{" "}
              {c.embeddingModel ?? "belum di-embed"}
            </div>
            <pre>{c.content}</pre>
          </div>
        ))}
    </>
  );
}
