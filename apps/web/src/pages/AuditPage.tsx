import { useEffect, useState } from "react";
import { api } from "../api";

type Log = {
  id: string;
  createdAt: string;
  action: string;
  userEmail: string | null;
  userRole: string | null;
  question: string | null;
  answer: string | null;
  retrievedChunkIds: string[] | null;
  guardrail: { flags?: string[]; input?: { category?: string; reason?: string } } | null;
  model: string | null;
  latencyMs: number | null;
};

/** Audit log percakapan (admin). */
export function AuditPage() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    api<Log[]>(`/api/audit-logs?blocked=${blocked}`).then(setLogs);
  }, [blocked]);

  return (
    <>
      <h1>Audit Log</h1>
      <label className="row small" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={blocked} onChange={(e) => setBlocked(e.target.checked)} /> hanya yang diblokir guardrail
      </label>
      <table>
        <thead>
          <tr>
            <th>Waktu</th>
            <th>User</th>
            <th>Pertanyaan / Jawaban</th>
            <th>Guardrail</th>
            <th>Chunk</th>
            <th>Latensi</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="small">{new Date(l.createdAt).toLocaleString("id-ID")}</td>
              <td className="small">
                {l.userEmail}
                <div className="muted">{l.userRole}</div>
              </td>
              <td className="small">
                <b>{l.question}</b>
                <div className="muted">{l.answer?.slice(0, 200)}</div>
              </td>
              <td className="small">
                <span className={`badge ${l.action === "chat_blocked" ? "failed" : "done"}`}>{l.action}</span>
                <div>{l.guardrail?.input?.category}</div>
                <div className="muted">{l.guardrail?.flags?.join(", ")}</div>
                {l.action.startsWith("customer_data") && (
                  <div className="muted">
                    {String((l.guardrail as any)?.tool ?? "")} · CIF {String((l.guardrail as any)?.cif ?? "-")} · {String((l.guardrail as any)?.rowCount ?? 0)} baris
                  </div>
                )}
              </td>
              <td className="small">{l.retrievedChunkIds?.length ?? 0}</td>
              <td className="small">
                {l.latencyMs} ms<div className="muted">{l.model}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
