import { useEffect, useState } from "react";
import { api } from "../api";

/** Lab 1: uji endpoint POST /api/llm/chat dengan tiga mode. */
export function PlaygroundPage() {
  const [info, setInfo] = useState<any>(null);
  const [mode, setMode] = useState("plain");
  const [message, setMessage] = useState("Saya sudah transfer kemarin tapi saldo penerima belum masuk, padahal rekening saya sudah terpotong. Tolong dibantu!");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/llm/info").then(setInfo).catch(() => {});
  }, []);

  const send = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await api("/api/llm/chat", { method: "POST", body: JSON.stringify({ message, mode }) }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const examples: Record<string, string> = {
    plain: "Jelaskan perbedaan tabungan dan deposito dalam 3 poin.",
    structured: "Kartu kredit saya kena biaya tahunan padahal dijanjikan gratis. Saya kecewa sekali!",
    tool: "Kalau saya deposito 50 juta dengan bunga 4,25% per tahun selama 6 bulan, dapat bunga berapa?",
  };

  return (
    <>
      <h1>LLM Playground</h1>
      {info && (
        <p className="muted small">
          LLM: <b>{info.llm.model}</b> @ {info.llm.baseURL} · Embedding: <b>{info.embedding.model}</b> @ {info.embedding.baseURL}
        </p>
      )}
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          {["plain", "structured", "tool"].map((m) => (
            <button
              key={m}
              className={mode === m ? "" : "secondary"}
              onClick={() => {
                setMode(m);
                setMessage(examples[m]!);
              }}
            >
              {m}
            </button>
          ))}
        </div>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} />
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={send} disabled={busy}>
            {busy ? "Memproses..." : "Kirim"}
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {result && (
        <div className="card">
          <div className="small muted">
            {result.model} · {result.latencyMs} ms {result.usage && `· ${result.usage.total_tokens} token`}
          </div>
          {result.answer && <p style={{ whiteSpace: "pre-wrap" }}>{result.answer}</p>}
          <pre>{JSON.stringify(result.data ?? result.toolCalls ?? result, null, 2)}</pre>
        </div>
      )}
    </>
  );
}
