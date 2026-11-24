import { Router } from "express";
import { z } from "zod";
import { retrieve, type SearchMode } from "../../rag/retriever";
import { verifyToken } from "../../lib/auth";

/** Lab 3: endpoint pencarian dan perbandingan strategi retrieval. */
export const searchRoutes = Router();
searchRoutes.use(verifyToken);

const bodySchema = z.object({
  query: z.string().min(2).max(1000),
  mode: z.enum(["vector", "hybrid", "hybrid_rerank"]).default("hybrid"),
  k: z.number().int().min(1).max(20).default(5),
  multiQuery: z.boolean().default(false),
  category: z.string().optional(),
});

searchRoutes.post("/", async (req, res) => {
  const body = bodySchema.parse(req.body);
  const started = Date.now();
  const results = await retrieve(body.query, { ...body, role: req.user!.role });
  res.json({ query: body.query, mode: body.mode, latencyMs: Date.now() - started, results });
});

/** Jalankan ketiga mode sekaligus agar mudah dibandingkan di halaman uji pencarian. */
searchRoutes.post("/compare", async (req, res) => {
  const body = bodySchema.parse(req.body);
  const modes: SearchMode[] = ["vector", "hybrid", "hybrid_rerank"];
  const out = [];
  for (const mode of modes) {
    const started = Date.now();
    const results = await retrieve(body.query, { ...body, mode, role: req.user!.role });
    out.push({ mode, latencyMs: Date.now() - started, results });
  }
  res.json({ query: body.query, runs: out });
});
