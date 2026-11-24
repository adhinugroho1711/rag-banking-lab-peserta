import { useEffect, useRef, useState } from "react";
import { api, getToken, streamChat, type Citation } from "../api";

type Msg = { id?: string; role: "user" | "assistant"; content: string; citations?: Citation[] | null; flags?: string[] };
type Session = { id: string; title: string; updatedAt: string };

const NODE_LABEL: Record<string, string> = {
  guard_input: "memeriksa keamanan pertanyaan",
  router: "memahami pertanyaan",
  retrieve: "mencari dokumen",
  grade: "menilai relevansi",
  rewrite: "menulis ulang query",
  generate: "menyusun jawaban",
  guard_output: "memeriksa jawaban",
};

/** Chatbot dokumen dengan streaming dan sitasi (UI starter; streaming SSE dikerjakan di Lab 4). */
export function ChatPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const loadSessions = () => api<Session[]>("/api/chat/sessions").then(setSessions).catch(() => {});
  useEffect(() => {
    loadSessions();
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const openSession = async (id: string) => {
    setSessionId(id);
    setMessages(await api<Msg[]>(`/api/chat/sessions/${id}/messages`));
  };
  const newSession = () => {
    setSessionId(undefined);
    setMessages([]);
  };

  const send = async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", content: question }, { role: "assistant", content: "" }]);
    const patchLast = (fn: (m: Msg) => Msg) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);

    try {
      await streamChat({ question, sessionId }, (e) => {
        if (e.type === "session") setSessionId(e.sessionId);
        if (e.type === "status") setStatus(NODE_LABEL[e.node] ?? e.node);
        if (e.type === "token") patchLast((m) => ({ ...m, content: m.content + e.text }));
        if (e.type === "citations") patchLast((m) => ({ ...m, citations: e.citations }));
        // jawaban final sudah melewati guard_output (mis. PII dimasking), jadi menggantikan teks streaming
        if (e.type === "final") patchLast((m) => ({ ...m, id: e.messageId, content: e.answer, citations: e.citations, flags: e.flags }));
        if (e.type === "error") patchLast((m) => ({ ...m, content: `⚠️ ${e.message}` }));
      });
    } catch (err) {
      patchLast((m) => ({ ...m, content: `⚠️ ${(err as Error).message}` }));
    } finally {
      setBusy(false);
      setStatus("");
      loadSessions();
    }
  };

  const openCitation = (c: Citation) => {
    window.open(`/api/documents/${c.documentId}/file?token=${getToken()}${c.page ? `#page=${c.page}` : ""}`, "_blank");
  };

  return (
    <div className="chat">
      <div className="sessions">
        <button onClick={newSession} style={{ background: "var(--primary)", color: "#fff" }}>
          + Percakapan baru
        </button>
        {sessions.map((s) => (
          <button key={s.id} className={s.id === sessionId ? "active" : ""} onClick={() => openSession(s.id)} title={s.title}>
            {s.title}
          </button>
        ))}
      </div>
      <div className="chat-main">
        <div className="messages">
          {messages.length === 0 && (
            <div className="muted pad">
              Tanyakan apa saja tentang SOP, kebijakan, dan produk bank. Contoh: "Apa saja dokumen yang diperlukan untuk membuka rekening tabungan
              perorangan?"
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.content || (busy && i === messages.length - 1 ? "..." : "")}
              {m.citations && m.citations.length > 0 && (
                <div className="cites">
                  {m.citations.map((c) => (
                    <button key={c.n} className="cite" title={c.snippet} onClick={() => openCitation(c)}>
                      [{c.n}] {c.title}
                      {c.page ? `, hal. ${c.page}` : ""}
                    </button>
                  ))}
                </div>
              )}
              {m.flags && m.flags.length > 0 && <div className="flags">guardrail: {m.flags.join(", ")}</div>}
            </div>
          ))}
          <div ref={bottom} />
        </div>
        {status && <div className="status">⏳ {status}...</div>}
        <div className="composer">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Tulis pertanyaan... (Enter untuk kirim)"
          />
          <button onClick={send} disabled={busy}>
            Kirim
          </button>
        </div>
      </div>
    </div>
  );
}
