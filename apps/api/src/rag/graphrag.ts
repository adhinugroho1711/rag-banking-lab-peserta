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

const entitySchema = z.object({ entities: z.array(z.string()).max(5) });

export async function graphContext(question: string, allowedDocIds?: string[]): Promise<GraphFact[]> {
  if (!config.GRAPH_ENABLED) return [];
  const { data } = await chatJson(
    [
      {
        role: "system",
        content: 'Sebutkan entitas penting (produk, unit kerja, dokumen, proses, regulasi) dalam pertanyaan. JSON {"entities":[...]}',
      },
      { role: "user", content: question },
    ],
    entitySchema,
    "entities",
  );
  if (data.entities.length === 0) return [];

  const session = getDriver().session();
  try {
    const result = await session.run(
      `UNWIND $names AS name
       MATCH (n:__Entity__) WHERE toLower(n.id) CONTAINS toLower(name)
       MATCH (n)-[r]-(m:__Entity__)
       WHERE type(r) <> 'MENTIONS'
       OPTIONAL MATCH (d:Document)-[:MENTIONS]->(m)
       WITH n, r, m, collect(DISTINCT d.documentId) AS docs
       WHERE $docIds IS NULL OR any(x IN docs WHERE x IN $docIds)
       RETURN DISTINCT n.id AS source, type(r) AS relation, m.id AS target, head(docs) AS documentId
       LIMIT 40`,
      { names: data.entities, docIds: allowedDocIds ?? null },
    );
    return result.records.map((r) => ({
      source: r.get("source"),
      relation: r.get("relation"),
      target: r.get("target"),
      documentId: r.get("documentId") ?? undefined,
    }));
  } catch (err) {
    console.warn("[graphrag] Neo4j tidak tersedia:", (err as Error).message);
    return [];
  } finally {
    await session.close();
  }
}
