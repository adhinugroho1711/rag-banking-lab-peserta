import type { ChunkMetadata, Document } from "@rag/shared/db";

/** Satu halaman teks hasil parsing. Untuk DOCX/TXT hanya ada satu "halaman". */
export type Page = { page: number; text: string };

export type ChunkDraft = { content: string; metadata: ChunkMetadata; tokenCount: number };

/** Konteks yang mengalir dari satu tahap ke tahap berikutnya dalam satu kali proses dokumen. */
export type PipelineContext = {
  doc: Document;
  pages: Page[];
  piiCounts: Record<string, number>;
  chunks: ChunkDraft[];
  /** id chunk yang sudah tersimpan di database (setelah tahap chunk) */
  chunkIds: string[];
  log: (msg: string) => void;
};

export type StageResult = { message?: string; detail?: Record<string, unknown>; skipped?: boolean };
export type Stage = { name: string; enabled?: () => boolean; run: (ctx: PipelineContext) => Promise<StageResult> };
