import { and, eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { db, documents, ingestionJobs } from "@rag/shared/db";
import { parseStage } from "./stages/parse";
import { cleanStage } from "./stages/clean";
import { piiStage } from "./stages/pii";
import { chunkStage } from "./stages/chunk";
import { embedStage } from "./stages/embed";
import { graphStage } from "./stages/graph";
import type { PipelineContext, Stage } from "./types";

/**
 * Pipeline ingestion bertahap (starter code).
 * Setiap tahap mencatat status, durasi, pesan, dan detail ke tabel ingestion_jobs,
 * sehingga dashboard bisa menampilkan progres secara live.
 */
export const STAGES: Stage[] = [
  { name: "parse", run: parseStage },
  { name: "clean", run: cleanStage },
  { name: "pii", run: piiStage },
  { name: "chunk", run: chunkStage },
  { name: "embed", run: embedStage },
  { name: "graph", run: graphStage, enabled: () => config.GRAPH_ENABLED },
];

/** Error jaringan/sementara layak di-retry oleh pg-boss; error lain langsung gagal. */
function isTransient(err: unknown) {
  const msg = String((err as Error)?.message ?? err);
  const status = (err as { status?: number })?.status;
  return /ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|socket hang up/i.test(msg) || status === 429 || (status ?? 0) >= 500;
}

export async function runPipeline(documentId: string) {
  const [doc] = await db.select().from(documents).where(eq(documents.id, documentId));
  if (!doc) {
    console.warn(`[pipeline] dokumen ${documentId} tidak ditemukan, job dilewati`);
    return;
  }

  const active = STAGES.filter((s) => s.enabled?.() ?? true);
  await db.delete(ingestionJobs).where(eq(ingestionJobs.documentId, doc.id));
  await db.insert(ingestionJobs).values(active.map((s, i) => ({ documentId: doc.id, stage: s.name, stageOrder: i })));
  await db.update(documents).set({ status: "processing", error: null, updatedAt: new Date() }).where(eq(documents.id, doc.id));

  const ctx: PipelineContext = {
    doc,
    pages: [],
    piiCounts: {},
    chunks: [],
    chunkIds: [],
    log: (msg) => console.log(`[pipeline] ${doc.title}: ${msg}`),
  };

  for (const stage of active) {
    const where = and(eq(ingestionJobs.documentId, doc.id), eq(ingestionJobs.stage, stage.name));
    const started = Date.now();
    await db.update(ingestionJobs).set({ status: "running", startedAt: new Date(), attempt: 1 }).where(where);
    ctx.log(`tahap ${stage.name} dimulai`);
    try {
      const result = await stage.run(ctx);
      await db
        .update(ingestionJobs)
        .set({
          status: result.skipped ? "skipped" : "done",
          message: result.message ?? null,
          detail: result.detail ?? null,
          finishedAt: new Date(),
          durationMs: Date.now() - started,
        })
        .where(where);
      ctx.log(`tahap ${stage.name} ${result.skipped ? "dilewati" : "selesai"} (${Date.now() - started} ms) ${result.message ?? ""}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx.log(`tahap ${stage.name} GAGAL: ${message}`);
      await db
        .update(ingestionJobs)
        .set({ status: "failed", message, finishedAt: new Date(), durationMs: Date.now() - started })
        .where(where);
      await db
        .update(documents)
        .set({ status: "failed", error: `[${stage.name}] ${message}`, updatedAt: new Date() })
        .where(eq(documents.id, doc.id));
      if (isTransient(err)) throw err; // biarkan pg-boss melakukan retry
      return;
    }
  }

  await db
    .update(documents)
    .set({
      status: "ready",
      pageCount: ctx.pages.length,
      chunkCount: ctx.chunkIds.length,
      piiCount: Object.values(ctx.piiCounts).reduce((a, b) => a + b, 0),
      piiSummary: ctx.piiCounts,
      updatedAt: new Date(),
    })
    .where(eq(documents.id, doc.id));
  ctx.log("selesai, status ready");
}
