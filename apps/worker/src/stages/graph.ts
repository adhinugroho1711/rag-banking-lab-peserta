import { Document } from "@langchain/core/documents";
import { LLMGraphTransformer } from "@langchain/community/experimental/graph_transformers/llm";
import { Neo4jGraph } from "@langchain/community/graphs/neo4j_graph";
import { inArray } from "drizzle-orm";
import { createChatModel } from "@rag/shared/ai";
import { config } from "@rag/shared/config";
import { chunks, db } from "@rag/shared/db";
import type { PipelineContext, StageResult } from "../types";

/**
 * Tahap 6 (opsional, Lab 5) - GRAPH: ekstraksi entitas dan relasi dengan LLMGraphTransformer
 * lalu simpan ke Neo4j. Aktif jika GRAPH_ENABLED=true.
 */
export const GRAPH_SCHEMA = {
  allowedNodes: ["Produk", "Prosedur", "Dokumen", "UnitKerja", "Jabatan", "Regulasi", "Persyaratan", "Biaya", "Sistem"],
  allowedRelationships: ["MENGATUR", "MEMBUTUHKAN", "DILAKUKAN_OLEH", "MENYETUJUI", "BAGIAN_DARI", "MERUJUK", "DIKENAKAN"],
};
const MAX_CHUNKS = 40;

export async function graphStage(ctx: PipelineContext): Promise<StageResult> {
  const rows = await db
    .select({ id: chunks.id, content: chunks.content })
    .from(chunks)
    .where(inArray(chunks.id, ctx.chunkIds.slice(0, MAX_CHUNKS)));

  const transformer = new LLMGraphTransformer({ llm: createChatModel({ temperature: 0 }), ...GRAPH_SCHEMA });
  const docs = rows.map(
    (r) => new Document({ pageContent: r.content, metadata: { documentId: ctx.doc.id, title: ctx.doc.title, chunkId: r.id } }),
  );
  const graphDocs = await transformer.convertToGraphDocuments(docs);

  const graph = await Neo4jGraph.initialize({ url: config.NEO4J_URL, username: config.NEO4J_USER, password: config.NEO4J_PASSWORD });
  try {
    await graph.query("MATCH (d:Document {documentId: $id}) DETACH DELETE d", { id: ctx.doc.id });
    await graph.addGraphDocuments(graphDocs, { baseEntityLabel: true, includeSource: true });
  } finally {
    await graph.close();
  }
  const nodes = graphDocs.reduce((n, g) => n + g.nodes.length, 0);
  const rels = graphDocs.reduce((n, g) => n + g.relationships.length, 0);
  return { message: `${nodes} entitas, ${rels} relasi ke Neo4j`, detail: { chunks: rows.length, nodes, relationships: rels } };
}
