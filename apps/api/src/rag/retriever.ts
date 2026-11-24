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

type Row = { id: string; document_id: string; title: string; content: string; metadata: ChunkMetadata; score: number };

function toRetrieved(r: Row, scores: RetrievedChunk["scores"]): RetrievedChunk {
  return { id: r.id, documentId: r.document_id, title: r.title, content: r.content, metadata: r.metadata, score: Number(r.score), scores };
}

/** Filter umum: hanya dokumen ready, model embedding aktif, dan (Lab 4) role user. */
function filters(opts: RetrieveOptions): SQL {
  const roleFilter = sql``; // TODO Lab 4: tambahkan filter `AND <role> = ANY(d.access_roles)`
  const categoryFilter = opts.category ? sql`AND d.category = ${opts.category}` : sql``;
  return sql`d.status = 'ready' ${roleFilter} ${categoryFilter}`;
}

/** Vector search: cosine distance (<=>) di pgvector, memakai index HNSW. */
export async function vectorSearch(query: string, limit: number, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  const vec = `[${(await embedOne(query)).join(",")}]`;
  const { rows } = await db.execute<Row>(sql`
    SELECT c.id, c.document_id, d.title, c.content, c.metadata,
           1 - (c.embedding <=> ${vec}::vector) AS score
    FROM chunks c JOIN documents d ON d.id = c.document_id
    WHERE ${filters(opts)}
      AND c.embedding IS NOT NULL
      AND c.embedding_model = ${config.EMBEDDING_MODEL}
    ORDER BY c.embedding <=> ${vec}::vector
    LIMIT ${limit}`);
  return rows.map((r) => toRetrieved(r, { vector: Number(r.score) }));
}

/** Full-text search PostgreSQL (kolom generated content_tsv), kata-kata digabung dengan OR. */
export async function keywordSearch(query: string, limit: number, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  const terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
  if (terms.length === 0) return [];
  const tsquery = terms.join(" | ");
  const { rows } = await db.execute<Row>(sql`
    SELECT c.id, c.document_id, d.title, c.content, c.metadata,
           ts_rank_cd(c.content_tsv, to_tsquery('simple', ${tsquery})) AS score
    FROM chunks c JOIN documents d ON d.id = c.document_id
    WHERE ${filters(opts)}
      AND c.content_tsv @@ to_tsquery('simple', ${tsquery})
    ORDER BY score DESC
    LIMIT ${limit}`);
  return rows.map((r) => toRetrieved(r, { keyword: Number(r.score) }));
}

/** Reciprocal Rank Fusion: skor = sum(1 / (60 + rank)) dari setiap daftar hasil. */
export function rrf(lists: RetrievedChunk[][], k = 60): RetrievedChunk[] {
  const merged = new Map<string, RetrievedChunk>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const prev = merged.get(item.id);
      const add = 1 / (k + rank + 1);
      if (prev) {
        prev.scores = { ...prev.scores, ...item.scores, rrf: (prev.scores.rrf ?? 0) + add };
      } else {
        merged.set(item.id, { ...item, scores: { ...item.scores, rrf: add } });
      }
    });
  }
  return [...merged.values()]
    .map((c) => ({ ...c, score: c.scores.rrf! }))
    .sort((a, b) => b.score - a.score);
}

const rerankSchema = z.object({
  scores: z.array(z.object({ i: z.number().int(), score: z.number().min(0).max(10) })),
});

/** Reranking dengan LLM sebagai penilai relevansi (alternatif: cross-encoder seperti bge-reranker). */
export async function rerank(query: string, candidates: RetrievedChunk[], k: number): Promise<RetrievedChunk[]> {
  if (candidates.length === 0) return [];
  const list = candidates.map((c, i) => `[${i}] ${c.content.slice(0, 700).replace(/\s+/g, " ")}`).join("\n\n");
  const { data } = await chatJson(
    [
      {
        role: "system",
        content:
          "Nilai relevansi setiap potongan dokumen terhadap pertanyaan, skala 0 (tidak relevan) sampai 10 (menjawab langsung). " +
          'Kembalikan JSON {"scores":[{"i":<nomor>,"score":<0-10>}]} untuk SEMUA potongan.',
      },
      { role: "user", content: `Pertanyaan: ${query}\n\nPotongan:\n${list}` },
    ],
    rerankSchema,
    "rerank",
  );
  const byIndex = new Map(data.scores.map((s) => [s.i, s.score]));
  return candidates
    .map((c, i) => ({ ...c, score: (byIndex.get(i) ?? 0) / 10, scores: { ...c.scores, rerank: byIndex.get(i) ?? 0 } }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const variantsSchema = z.object({ queries: z.array(z.string()).min(1).max(4) });

/** Query rewriting / multi-query: minta LLM membuat variasi pertanyaan. */
export async function expandQuery(query: string): Promise<string[]> {
  const { data } = await chatJson(
    [
      {
        role: "system",
        content:
          "Tulis ulang pertanyaan user menjadi 3 variasi query pencarian dokumen perbankan (Bahasa Indonesia, " +
          'pakai istilah formal/sinonim). Balas JSON {"queries":[...]}',
      },
      { role: "user", content: query },
    ],
    variantsSchema,
    "queries",
  );
  return [query, ...data.queries.filter((q) => q !== query)];
}

/** Titik masuk retrieval untuk /api/search dan chatbot. */
export async function retrieve(query: string, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  const mode = opts.mode ?? "hybrid";
  const k = opts.k ?? 5;
  const queries = opts.multiQuery ? await expandQuery(query) : [query];

  if (mode === "vector") {
    const lists = await Promise.all(queries.map((q) => vectorSearch(q, k, opts)));
    return lists.length === 1 ? lists[0]! : rrf(lists).slice(0, k);
  }

  const pool = 20; // kandidat per daftar sebelum fusion
  const lists = (
    await Promise.all(queries.map(async (q) => [await vectorSearch(q, pool, opts), await keywordSearch(q, pool, opts)]))
  ).flat();
  const fused = rrf(lists);
  if (mode === "hybrid") return fused.slice(0, k);
  return rerank(query, fused.slice(0, 15), k);
}
