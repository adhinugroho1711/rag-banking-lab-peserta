import { Router } from "express";
import { desc, eq, sql } from "drizzle-orm";
import { auditLogs, db, users } from "@rag/shared/db";
import { requireRole, verifyToken } from "../../lib/auth";

/** Audit log percakapan (starter code; pencatatannya dikerjakan di Lab 4). Hanya admin. */
export const auditRoutes = Router();
auditRoutes.use(verifyToken, requireRole("admin"));

auditRoutes.get("/", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const onlyBlocked = req.query.blocked === "true";
  const rows = await db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      action: auditLogs.action,
      userEmail: users.email,
      userRole: auditLogs.userRole,
      question: auditLogs.question,
      answer: auditLogs.answer,
      retrievedChunkIds: auditLogs.retrievedChunkIds,
      guardrail: auditLogs.guardrail,
      model: auditLogs.model,
      latencyMs: auditLogs.latencyMs,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(onlyBlocked ? eq(auditLogs.action, "chat_blocked") : sql`true`)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
  res.json(rows);
});
