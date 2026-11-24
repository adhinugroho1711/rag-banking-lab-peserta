import neo4j, { type Driver } from "neo4j-driver";
import { z } from "zod";
import { chatJson } from "@rag/shared/ai";
import { config } from "@rag/shared/config";

/**
 * GraphRAG (Lab 5): ambil fakta dari knowledge graph Neo4j yang dibangun worker
 * (tahap "graph", LLMGraphTransformer). Berguna untuk pertanyaan lintas dokumen,
 * mis. "unit apa saja yang terlibat dalam proses X dan dokumen mana yang mengaturnya?"
 */

export type GraphFact = { source: string; relation: string; target: string; documentId?: string };

let driver: Driver | null = null;
function getDriver() {
  driver ??= neo4j.driver(config.NEO4J_URL, neo4j.auth.basic(config.NEO4J_USER, config.NEO4J_PASSWORD));
  return driver;
}

void z; void chatJson; void getDriver;
export async function graphContext(question: string, allowedDocIds?: string[]): Promise<GraphFact[]> {
  // TODO Lab 5: ekstrak entitas dari pertanyaan lalu query tetangganya di Neo4j. Lihat docs/labs/lab-5.md.
  return [];
}
