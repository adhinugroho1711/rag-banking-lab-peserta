import { useEffect, useState } from "react";
import { api } from "../api";

type Run = { id: string; kind: string; label: string; summary: Record<string, any>; createdAt: string };

/** Lab 5: ringkasan hasil evaluasi kualitas, red teaming, dan retrieval per model. */
export function EvalPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  useEffect(() => {
    api<Run[]>("/api/eval/runs").then(setRuns);
  }, []);

  const kinds = ["quality", "redteam", "retrieval"];
  kinds.push("router"); // akurasi router dokumen/database (scripts/router-eval.ts)
  return (
    <>
      <h1>Evaluasi & Red Teaming</h1>
      <p className="muted small">
        Data diimpor dari hasil promptfoo dengan <code>bun run eval:import &lt;file.json&gt; &lt;kind&gt; &lt;label&gt;</code>.
      </p>
      {kinds.map((kind) => {
        const list = runs.filter((r) => r.kind === kind);
        if (list.length === 0) return null;
        const metrics = [...new Set(list.flatMap((r) => Object.keys(r.summary)))];
        return (
          <div key={kind}>
            <h2>{kind}</h2>
            <table>
              <thead>
                <tr>
                  <th>Model / label</th>
                  {metrics.map((m) => (
                    <th key={m}>{m}</th>
                  ))}
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>{r.label}</b>
                    </td>
                    {metrics.map((m) => (
                      <td key={m}>{typeof r.summary[m] === "number" ? Number(r.summary[m]).toFixed(m.includes("Rate") || r.summary[m] <= 1 ? 2 : 0) : String(r.summary[m] ?? "-")}</td>
                    ))}
                    <td className="small muted">{new Date(r.createdAt).toLocaleString("id-ID")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      {runs.length === 0 && <p className="muted">Belum ada hasil evaluasi.</p>}
    </>
  );
}
