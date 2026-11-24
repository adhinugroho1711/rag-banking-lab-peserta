import { CharacterTextSplitter, RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { chunks, db } from "@rag/shared/db";
import type { ChunkDraft, Page, PipelineContext, StageResult } from "../types";

/**
 * Tahap 4 - CHUNK: potong teks menjadi chunk + metadata (halaman, bagian/section).
 * Strategi (CHUNK_STRATEGY):
 *   fixed     : potong tiap N karakter (baseline, sering memotong di tengah kalimat)
 *   recursive : RecursiveCharacterTextSplitter (paragraf -> kalimat -> kata)
 *   structure : potong per heading (BAB, Pasal, "1.2 Judul", "# Judul"), lalu recursive
 *               jika masih terlalu panjang; judul bagian ditempel di awal chunk.
 */
export type ChunkStrategy = "fixed" | "recursive" | "structure";

/** Pola heading umum di SOP/kebijakan bank. */
export const HEADING = /^(#{1,3}\s+.+|BAB\s+[IVXLC\d]+\b.*|Pasal\s+\d+.*|Bagian\s+\w+.*|\d+(\.\d+){0,2}\.?\s+[A-Z][^.!?]{2,80})$/;

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

void [CharacterTextSplitter, RecursiveCharacterTextSplitter, eq, config, chunks, db];
type _Unused = ChunkDraft | Page;

export async function chunkPages(pages: Page[], strategy: ChunkStrategy = "recursive", size = 1000, overlap = 150): Promise<ChunkDraft[]> {
  // TODO Lab 2: implementasikan strategi fixed, recursive, dan structure. Lihat docs/labs/lab-2.md langkah 6.
  throw new Error("TODO Lab 2: implementasikan chunkPages");
}

export async function chunkStage(ctx: PipelineContext): Promise<StageResult> {
  // TODO Lab 2: panggil chunkPages(ctx.pages), simpan ke tabel chunks, isi ctx.chunkIds.
  throw new Error("TODO Lab 2: implementasikan chunkStage");
}
