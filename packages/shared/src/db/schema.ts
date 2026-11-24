import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";

/**
 * Skema database aplikasi. Semua tabel sudah disediakan sejak starter,
 * sehingga lab fokus pada logika pipeline, retrieval, dan agent.
 */

export const roleEnum = pgEnum("role", ["admin", "editor", "user"]);
export const ROLES = ["admin", "editor", "user"] as const;
export type Role = (typeof ROLES)[number];

export const documentStatusEnum = pgEnum("document_status", ["queued", "processing", "ready", "failed"]);
export const jobStatusEnum = pgEnum("job_status", ["pending", "running", "done", "failed", "skipped"]);

/** Dimensi kolom embedding. Harus sama dengan EMBEDDING_DIMENSIONS. */
export const EMBEDDING_DIM = 1024;

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

// ---------------------------------------------------------------- users
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 256 }).notNull().unique(),
  name: varchar("name", { length: 256 }).notNull(),
  password: varchar("password", { length: 512 }).notNull(),
  role: roleEnum("role").notNull().default("user"),
  status: boolean("status").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------- documents
export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 512 }).notNull(),
  category: varchar("category", { length: 128 }).notNull().default("umum"),
  filename: varchar("filename", { length: 512 }).notNull(),
  mimeType: varchar("mime_type", { length: 256 }).notNull(),
  storagePath: varchar("storage_path", { length: 1024 }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  checksum: varchar("checksum", { length: 64 }).notNull(),
  version: integer("version").notNull().default(1),
  /** Role yang boleh memakai dokumen ini sebagai konteks chatbot (Lab 4). */
  accessRoles: text("access_roles").array().notNull().default(sql`ARRAY['admin','editor','user']::text[]`),
  status: documentStatusEnum("status").notNull().default("queued"),
  pageCount: integer("page_count"),
  chunkCount: integer("chunk_count"),
  piiCount: integer("pii_count"),
  piiSummary: jsonb("pii_summary").$type<Record<string, number>>(),
  error: text("error"),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------- ingestion_jobs
/** Satu baris per tahap pipeline per dokumen: parse, clean, pii, chunk, embed, graph. */
export const ingestionJobs = pgTable(
  "ingestion_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    stage: varchar("stage", { length: 32 }).notNull(),
    stageOrder: integer("stage_order").notNull(),
    status: jobStatusEnum("status").notNull().default("pending"),
    attempt: integer("attempt").notNull().default(0),
    message: text("message"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("ingestion_jobs_document_idx").on(t.documentId)],
);

// ---------------------------------------------------------------- chunks
export type ChunkMetadata = {
  page?: number;
  section?: string;
  strategy?: string;
  title?: string;
  category?: string;
  [k: string]: unknown;
};

export const chunks = pgTable(
  "chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count"),
    metadata: jsonb("metadata").$type<ChunkMetadata>().notNull().default({}),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }),
    /** Model embedding yang dipakai untuk chunk ini; berbeda dari EMBEDDING_MODEL = perlu re-index. */
    embeddingModel: varchar("embedding_model", { length: 256 }),
    contentTsv: tsvector("content_tsv").generatedAlwaysAs(sql`to_tsvector('simple', content)`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("chunks_document_idx").on(t.documentId),
    index("chunks_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv_gin").using("gin", t.contentTsv),
  ],
);

// ---------------------------------------------------------------- chat
export type Citation = {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  page?: number;
  section?: string;
  snippet: string;
};

export const chatSessions = pgTable("chat_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 256 }).notNull().default("Percakapan baru"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 16 }).$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    citations: jsonb("citations").$type<Citation[]>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("chat_messages_session_idx").on(t.sessionId)],
);

// ---------------------------------------------------------------- audit_logs
export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  userRole: varchar("user_role", { length: 16 }),
  action: varchar("action", { length: 64 }).notNull(),
  sessionId: uuid("session_id"),
  question: text("question"),
  answer: text("answer"),
  retrievedChunkIds: jsonb("retrieved_chunk_ids").$type<string[]>(),
  guardrail: jsonb("guardrail").$type<Record<string, unknown>>(),
  model: varchar("model", { length: 256 }),
  latencyMs: integer("latency_ms"),
  usage: jsonb("usage").$type<Record<string, number>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------- eval_runs (Hari 5)
export const evalRuns = pgTable("eval_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: varchar("kind", { length: 32 }).notNull(), // quality | redteam | retrieval
  label: varchar("label", { length: 256 }).notNull(), // mis. "openai:gpt-4.1-mini"
  summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
  results: jsonb("results").$type<unknown[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type IngestionJob = typeof ingestionJobs.$inferSelect;
export type Chunk = typeof chunks.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
