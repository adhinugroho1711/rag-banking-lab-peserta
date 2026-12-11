import { and, asc, eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { auditLogs, chatMessages, chatSessions, db } from "@rag/shared/db";
import type { AuthUser } from "../../lib/auth";
import { HttpError } from "../../lib/http";
import { getRagGraph, type RagStateType } from "../../rag/graph";
import type { SearchMode } from "../../rag/retriever";
import { tracingCallbacks } from "../../rag/tracing";
import { getRagGraphFor } from "../../rag/graph";
import type { DataTable } from "../../rag/customer/tools";
import { localModelInfo } from "../../rag/customer/local-llm";
import { createThinkFilter } from "@rag/shared/ai";

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "status"; node: string }
  | { type: "token"; text: string }
  | { type: "citations"; citations: RagStateType["citations"] }
  | { type: "final"; answer: string; citations: RagStateType["citations"]; flags: string[]; messageId: string }
  | { type: "data"; source: "database" | "gabungan"; tables: DataTable[] }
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
  const started = Date.now();
  const session = await getOrCreateSession(input.user.id, input.sessionId, input.question);
  emit({ type: "session", sessionId: session.id });

  const history = (
    await db
      .select({ role: chatMessages.role, content: chatMessages.content })
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, session.id))
      .orderBy(asc(chatMessages.createdAt))
  ).slice(-10);

  await db.insert(chatMessages).values({ sessionId: session.id, role: "user", content: input.question });

  // graph sesuai role: node & tool data nasabah hanya ada di graph admin
  const graph = getRagGraphFor(input.user.role);
  let final: RagStateType | null = null;
  const stream = await graph.stream(
    {
      question: input.question,
      history,
      role: input.user.role,
      searchMode: input.searchMode ?? "hybrid",
      userId: input.user.id,
      sessionId: session.id,
    },
    {
      streamMode: ["messages", "updates", "values"],
      callbacks: tracingCallbacks({ userId: input.user.id, sessionId: session.id, role: input.user.role }),
      runName: "rag-chat",
    },
  );
  // token di dalam <think>...</think> (Qwen3/Qwen4) tidak dikirim ke chatbot
  const visible = createThinkFilter();
  for await (const [mode, chunk] of stream as AsyncIterable<[string, any]>) {
    if (mode === "messages") {
      const [msg, meta] = chunk;
      if ((meta?.langgraph_node === "generate" || meta?.langgraph_node === "smalltalk") && typeof msg.content === "string" && msg.content) {
        const text = visible(msg.content);
        if (text) emit({ type: "token", text });
      }
    } else if (mode === "updates") {
      for (const node of Object.keys(chunk)) {
        emit({ type: "status", node });
        if (node === "generate") emit({ type: "citations", citations: chunk[node].citations ?? [] });
        // tabel data mentah dari database, ditampilkan di chatbot dengan label sumber "database"
        if (node === "customer_data" && chunk[node].dataResults?.length) {
          emit({ type: "data", source: final?.source === "gabungan" ? "gabungan" : "database", tables: chunk[node].dataResults });
        }
      }
    } else if (mode === "values") {
      final = chunk as RagStateType;
    }
  }
  if (!final) throw new Error("Agent tidak menghasilkan jawaban");

  const [assistant] = await db
    .insert(chatMessages)
    .values({ sessionId: session.id, role: "assistant", content: final.answer, citations: final.citations })
    .returning();
  await db.update(chatSessions).set({ updatedAt: new Date() }).where(eq(chatSessions.id, session.id));

  // Audit log: siapa bertanya apa, chunk mana yang dipakai, guardrail apa yang aktif
  await db.insert(auditLogs).values({
    userId: input.user.id,
    userRole: input.user.role,
    action: final.route === "diblokir" ? "chat_blocked" : final.dataResults.length ? "chat_customer_data" : "chat",
    sessionId: session.id,
    question: input.question,
    answer: final.answer,
    retrievedChunkIds: final.retrieved.map((c) => c.id),
    guardrail: {
      input: final.inputVerdict,
      flags: final.flags,
      route: final.route,
      source: final.source,
      customerRoute: final.customerRoute,
      dataTools: final.dataResults.map((t) => ({ tool: t.tool, args: t.args, rows: t.rows.length, chart: t.chart?.type ?? null })),
    },
    model: final.privateMode ? `lokal:${localModelInfo.model}` : config.LLM_MODEL,
    latencyMs: Date.now() - started,
  });

  emit({ type: "final", answer: final.answer, citations: final.citations, flags: final.flags, messageId: assistant!.id });
  return { sessionId: session.id, state: final, latencyMs: Date.now() - started };
}
