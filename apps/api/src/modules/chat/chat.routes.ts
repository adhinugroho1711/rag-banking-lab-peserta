import { Router } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { chatMessages, chatSessions, db } from "@rag/shared/db";
import { verifyToken } from "../../lib/auth";
import { HttpError } from "../../lib/http";
import { runChat, type ChatEvent } from "./chat.service";

export const chatRoutes = Router();
chatRoutes.use(verifyToken);

const bodySchema = z.object({
  question: z.string().min(1).max(2000),
  sessionId: z.string().uuid().optional(),
  searchMode: z.enum(["vector", "hybrid", "hybrid_rerank"]).optional(),
});

// ---------------------------------------------------------------- sesi (starter)
chatRoutes.get("/sessions", async (req, res) => {
  res.json(await db.select().from(chatSessions).where(eq(chatSessions.userId, req.user!.id)).orderBy(desc(chatSessions.updatedAt)));
});

chatRoutes.get("/sessions/:id/messages", async (req, res) => {
  const [s] = await db.select().from(chatSessions).where(and(eq(chatSessions.id, String(req.params.id)), eq(chatSessions.userId, req.user!.id)));
  if (!s) throw new HttpError(404, "Sesi tidak ditemukan");
  res.json(await db.select().from(chatMessages).where(eq(chatMessages.sessionId, s.id)).orderBy(asc(chatMessages.createdAt)));
});

chatRoutes.delete("/sessions/:id", async (req, res) => {
  await db.delete(chatSessions).where(and(eq(chatSessions.id, String(req.params.id)), eq(chatSessions.userId, req.user!.id)));
  res.status(204).end();
});

// ---------------------------------------------------------------- chat streaming (Lab 4)
/** Server-Sent Events: setiap event dikirim sebagai `event: <type>\ndata: <json>\n\n`. */
chatRoutes.post("/", async (req, res) => {
  const body = bodySchema.parse(req.body);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (e: ChatEvent) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  try {
    await runChat({ user: req.user!, ...body }, send);
  } catch (err) {
    console.error("[chat]", err);
    send({ type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    res.end();
  }
});

/** Versi non-streaming untuk evaluasi otomatis (promptfoo, Lab 5). */
chatRoutes.post("/complete", async (req, res) => {
  const body = bodySchema.parse(req.body);
  const out = await runChat({ user: req.user!, ...body });
  res.json({
    sessionId: out.sessionId,
    answer: out.state.answer,
    citations: out.state.citations,
    contexts: out.state.relevant.map((c) => c.content),
    flags: out.state.flags,
    route: out.state.route,
    latencyMs: out.latencyMs,
    source: out.state.source,
    data: out.state.dataResults,
  });
});
