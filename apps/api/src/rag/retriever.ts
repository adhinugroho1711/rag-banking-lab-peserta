import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { chatJson, embedOne } from "@rag/shared/ai";
import { config } from "@rag/shared/config";
import { db, type ChunkMetadata, type Role } from "@rag/shared/db";

export type SearchMode = "vector" | "hybrid" | "hybrid_rerank";

export type RetrievedChunk = {
  id: string;
  documentId: string;
  title: string;
  content: string;
  metadata: ChunkMetadata;
  score: number;
  scores: { vector?: number; keyword?: number; rrf?: number; rerank?: number };
};

export type RetrieveOptions = {
  mode?: SearchMode;
  k?: number;
  /** Role user yang bertanya; dokumen di luar access_roles tidak boleh terambil (Lab 4). */
  role?: Role;
  /** Multi-query: buat beberapa variasi pertanyaan lalu gabungkan hasilnya. */
  multiQuery?: boolean;
  category?: string;
};

// Kata umum Bahasa Indonesia yang tidak berguna untuk pencarian kata kunci
const STOPWORDS = new Set(
  "apa apakah bagaimana berapa bisa boleh dan dari dengan di ini itu jika ke kah mana oleh pada saya untuk yang adalah atau juga akan dalam tidak harus saja kami kita anda".split(" "),
);

void chatJson; void embedOne; void config; void db; void sql; void z; void STOPWORDS;
type _Unused = SQL;

export function rrf(lists: RetrievedChunk[][], k = 60): RetrievedChunk[] {
  throw new Error("TODO Lab 3: implementasikan Reciprocal Rank Fusion");
}

export async function retrieve(query: string, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  // TODO Lab 3: vectorSearch, keywordSearch, rrf, rerank, expandQuery. Lihat docs/labs/lab-3.md.
  throw new Error("TODO Lab 3: implementasikan retrieve()");
}
