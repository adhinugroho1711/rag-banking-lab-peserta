import { eq, inArray } from "drizzle-orm";
import { embed } from "@rag/shared/ai";
import { config } from "@rag/shared/config";
import { chunks, db } from "@rag/shared/db";
import type { PipelineContext, StageResult } from "../types";

/**
 * Tahap 5 - EMBED: hitung embedding setiap chunk dan simpan ke pgvector.
 * Model embedding dicatat per chunk (embedding_model). Jika EMBEDDING_MODEL diganti,
 * chunk lama tidak ikut dicari sampai dokumen di-index ulang (bun run reindex).
 */
export async function embedStage(ctx: PipelineContext): Promise<StageResult> {
  const rows = await db
    .select({ id: chunks.id, content: chunks.content })
    .from(chunks)
    .where(inArray(chunks.id, ctx.chunkIds));
  const started = Date.now();
  const vectors = await embed(rows.map((r) => r.content));

  for (let i = 0; i < rows.length; i++) {
    await db
      .update(chunks)
      .set({ embedding: vectors[i]!, embeddingModel: config.EMBEDDING_MODEL })
      .where(eq(chunks.id, rows[i]!.id));
  }
  const tokens = rows.reduce((n, r) => n + Math.ceil(r.content.length / 4), 0);
  return {
    message: `${rows.length} chunk di-embed dengan ${config.EMBEDDING_MODEL}`,
    detail: { model: config.EMBEDDING_MODEL, baseURL: config.EMBEDDING_BASE_URL, dimensions: vectors[0]?.length, chunks: rows.length, approxTokens: tokens, ms: Date.now() - started },
  };
}
