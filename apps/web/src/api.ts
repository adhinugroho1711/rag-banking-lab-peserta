/** Wrapper fetch ke API backend. Token JWT disimpan di localStorage. */
export type Role = "admin" | "editor" | "user";
export type User = { id: string; email: string; name: string; role: Role; status?: boolean; createdAt?: string };
export type Citation = { n: number; chunkId: string; documentId: string; title: string; page?: number; section?: string; snippet: string };

const TOKEN_KEY = "rbl_token";
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) {
    setToken(null);
    if (location.pathname !== "/login") location.href = "/login";
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
  return data as T;
}

/** Tabel hasil tool data nasabah (hanya admin). */
export type DataTable = {
  tool: string;
  title: string;
  args: { cif?: string; account_no?: string; limit?: number };
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
  source: "database";
  fetchedAt: string;
  chart?: ChartSpec;
};
/** Spesifikasi grafik dari server (angka dari database, bukan dari model). */
export type ChartSpec = {
  type: "line" | "bar";
  title: string;
  xLabel: string;
  yLabel: string;
  unit: "IDR";
  x: string[];
  series: { name: string; values: number[] }[];
};

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "status"; node: string }
  | { type: "token"; text: string }
  | { type: "citations"; citations: Citation[] }
  | { type: "final"; answer: string; citations: Citation[]; flags: string[]; messageId: string }
  | { type: "data"; source: "database" | "gabungan"; tables: DataTable[] }
  | { type: "error"; message: string };

/**
 * Kirim pertanyaan ke POST /api/chat dan baca jawaban streaming (Server-Sent Events).
 * EventSource bawaan browser hanya mendukung GET, jadi stream dibaca manual dengan fetch + ReadableStream.
 */
export async function streamChat(body: { question: string; sessionId?: string }, onEvent: (e: ChatEvent) => void) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // setiap event SSE dipisahkan baris kosong
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const dataLine = raw.split("\n").find((l) => l.startsWith("data: "));
      if (dataLine) onEvent(JSON.parse(dataLine.slice(6)) as ChatEvent);
    }
  }
}
