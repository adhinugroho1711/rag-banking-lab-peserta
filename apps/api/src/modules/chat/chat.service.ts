import { and, asc, eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { auditLogs, chatMessages, chatSessions, db } from "@rag/shared/db";
import type { AuthUser } from "../../lib/auth";
import { HttpError } from "../../lib/http";
import { getRagGraph, type RagStateType } from "../../rag/graph";
import type { SearchMode } from "../../rag/retriever";
import { tracingCallbacks } from "../../rag/tracing";

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "status"; node: string }
  | { type: "token"; text: string }
  | { type: "citations"; citations: RagStateType["citations"] }
  | { type: "final"; answer: string; citations: RagStateType["citations"]; flags: string[]; messageId: string }
  | { type: "error"; message: string };

export type ChatInput = { user: AuthUser; question: string; sessionId?: string; searchMode?: SearchMode };

/** Ambil atau buat sesi chat milik user. */
export async function getOrCreateSession(userId: string, sessionId: string | undefined, question: string) {
  if (sessionId) {
    const [s] = await db.select().from(chatSessions).where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)));
    if (!s) throw new HttpError(404, "Sesi chat tidak ditemukan");
    return s;
  }
  const [s] = await db.insert(chatSessions).values({ userId, title: question.slice(0, 80) }).returning();
  return s!;
}

/**
 * Jalankan agent RAG, kirim event (token, status, sitasi) lewat callback, simpan riwayat dan audit log.
 * Dipakai oleh POST /api/chat (SSE) dan POST /api/chat/complete (JSON, untuk evaluasi promptfoo).
 */
export async function runChat(
  input: ChatInput,
  emit: (e: ChatEvent) => void = () => {},
): Promise<{ sessionId: string; state: RagStateType; latencyMs: number }> {
  // TODO Lab 4: buat/ambil sesi, muat riwayat, jalankan getRagGraph().stream(...),
  // kirim event token/status/citations/final, simpan chat_messages dan audit_logs.
  void [asc, config, auditLogs, chatMessages, chatSessions, getRagGraph, tracingCallbacks, emit];
  throw new Error("TODO Lab 4: implementasikan runChat()");
}
