import { useState } from "react";
import { api } from "../api";

type Result = { id: string; title: string; content: string; score: number; scores: Record<string, number>; metadata: Record<string, unknown> };
type Run = { mode: string; latencyMs: number; results: Result[] };

/** Lab 3: halaman uji pencarian, membandingkan vector, hybrid, dan hybrid + rerank berdampingan. */
export function SearchPage() {
  const [query, setQuery] = useState("Berapa setoran awal minimum untuk membuka Tabungan Nusantara?");
  const [k, setK] = useState(5);
  const [multiQuery, setMultiQuery] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ runs: Run[] }>("/api/search/compare", { method: "POST", body: JSON.stringify({ query, k, multiQuery }) });
      setRuns(r.runs);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>Uji Pencarian</h1>
      <div className="card row">
        <input className="grow" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
        <label className="small">
          k <input type="number" min={1} max={20} value={k} onChange={(e) => setK(Number(e.target.value))} style={{ width: 60 }} />
        </label>
        <label className="small">
          <input type="checkbox" checked={multiQuery} onChange={(e) => setMultiQuery(e.target.checked)} /> multi-query
        </label>
        <button onClick={search} disabled={busy}>
          {busy ? "Mencari..." : "Cari"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="grid3">
        {runs.map((run) => (
          <div key={run.mode}>
            <h2>
              {run.mode} <span className="small muted">{run.latencyMs} ms</span>
            </h2>
            {run.results.map((r, i) => (
              <div className="card" key={r.id}>
                <div className="small">
                  <b>
                    {i + 1}. {r.title}
                  </b>{" "}
                  <span className="muted">
                    hal. {String(r.metadata.page ?? "-")} {r.metadata.section ? `· ${String(r.metadata.section)}` : ""}
                  </span>
                </div>
                <div className="small muted">
                  {Object.entries(r.scores)
                    .map(([k, v]) => `${k}=${Number(v).toFixed(3)}`)
                    .join(" ")}
                </div>
                <p className="small">{r.content.slice(0, 280)}...</p>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
