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

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "status"; node: string }
  | { type: "token"; text: string }
  | { type: "citations"; citations: Citation[] }
  | { type: "final"; answer: string; citations: Citation[]; flags: string[]; messageId: string }
  | { type: "error"; message: string };

/**
 * Kirim pertanyaan ke POST /api/chat dan baca jawaban streaming (Server-Sent Events).
 * EventSource bawaan browser hanya mendukung GET, jadi stream dibaca manual dengan fetch + ReadableStream.
 */
export async function streamChat(body: { question: string; sessionId?: string }, onEvent: (e: ChatEvent) => void) {
  // TODO Lab 4: fetch POST /api/chat, baca res.body dengan getReader(), pecah per "\n\n",
  // parse baris "data: {...}" lalu panggil onEvent(). Lihat docs/labs/lab-4.md langkah 7.
  void body;
  onEvent({ type: "error", message: "TODO Lab 4: streamChat belum diimplementasikan" });
}
