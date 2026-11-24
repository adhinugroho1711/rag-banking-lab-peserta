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
  // TODO Lab 3: ambil chunk ctx.chunkIds, panggil embed(), simpan embedding + embedding_model.
  void [eq, inArray, embed, config, chunks, db, ctx];
  return { skipped: true, message: "Belum diimplementasikan (Lab 3)" };
}
