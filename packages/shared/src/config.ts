import { z } from "zod";

/**
 * Konfigurasi bersama untuk api, worker, dan script.
 * Semua nilai dibaca dari .env di root repo (bun --env-file=../../.env).
 */
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(3000),
  JWT_SECRET: z.string().min(8),
  DATABASE_URL: z.string().url(),
  UPLOAD_DIR: z.string().default("./uploads"),

  // Lapisan model AI: chat dan embedding diatur terpisah
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default("gpt-4.1-mini"),
  EMBEDDING_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  EMBEDDING_API_KEY: z.string().default(""),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_DIMENSIONS: z.coerce.number().default(1024),
  /** Jumlah teks per request embedding. Turunkan (mis. 16) jika provider cloud membatasi ukuran request. */
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().positive().default(64),

  PRESIDIO_ANALYZER_URL: z.string().default(""),
  PRESIDIO_ANONYMIZER_URL: z.string().default(""),
  DOCLING_URL: z.string().default(""),
  CHUNK_STRATEGY: z.enum(["fixed", "recursive", "structure"]).default("structure"),
  CHUNK_SIZE: z.coerce.number().default(1000),
  CHUNK_OVERLAP: z.coerce.number().default(150),

  GRAPH_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  NEO4J_URL: z.string().default("bolt://localhost:7687"),
  NEO4J_USER: z.string().default("neo4j"),
  NEO4J_PASSWORD: z.string().default("ragbanking123"),
  LANGFUSE_HOST: z.string().default("http://localhost:3001"),
  LANGFUSE_PUBLIC_KEY: z.string().default(""),
  LANGFUSE_SECRET_KEY: z.string().default(""),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Konfigurasi .env tidak valid:", z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export type Config = typeof config;
