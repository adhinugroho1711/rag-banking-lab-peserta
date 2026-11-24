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
  // TODO Lab 5: LLMGraphTransformer -> Neo4jGraph.addGraphDocuments(). Lihat docs/labs/lab-5.md.
  void [Document, LLMGraphTransformer, Neo4jGraph, inArray, createChatModel, config, chunks, db, ctx, MAX_CHUNKS];
  return { skipped: true, message: "Belum diimplementasikan (Lab 5)" };
}
