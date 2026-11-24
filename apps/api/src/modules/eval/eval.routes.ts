import { Router } from "express";
import { desc } from "drizzle-orm";
import { db, evalRuns } from "@rag/shared/db";
import { requireRole, verifyToken } from "../../lib/auth";

/** Hasil evaluasi dan red teaming (diimpor dari promptfoo oleh scripts/import-eval.ts, Lab 5). */
export const evalRoutes = Router();
evalRoutes.use(verifyToken, requireRole("admin", "editor"));

evalRoutes.get("/runs", async (_req, res) => {
  res.json(await db.select().from(evalRuns).orderBy(desc(evalRuns.createdAt)).limit(100));
});
