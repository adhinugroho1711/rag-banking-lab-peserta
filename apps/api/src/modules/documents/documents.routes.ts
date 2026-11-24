import { Router } from "express";
import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { config } from "@rag/shared/config";
import { chunks, db, documents, ingestionJobs, ROLES } from "@rag/shared/db";
import { enqueueIngest } from "@rag/shared/queue";
import { requireRole, verifyToken } from "../../lib/auth";
import { HttpError } from "../../lib/http";

/**
 * Manajemen dokumen (starter code), kecuali bagian enqueue job yang dikerjakan di Lab 2.
 */
export const documentRoutes = Router();

const uploadDir = resolve(config.UPLOAD_DIR);
const tmpDir = join(uploadDir, "tmp");

export const ALLOWED_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      mkdirSync(tmpDir, { recursive: true });
      cb(null, tmpDir);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!(extname(file.originalname).toLowerCase() in ALLOWED_TYPES)) {
      return cb(new HttpError(415, `Tipe file tidak didukung: ${file.originalname}`));
    }
    cb(null, true);
  },
});

const metaSchema = z.object({
  title: z.string().min(3).max(512).optional(),
  category: z.string().max(128).default("umum"),
  accessRoles: z
    .string()
    .default("admin,editor,user")
    .transform((s) => s.split(",").map((r) => r.trim()))
    .pipe(z.array(z.enum(ROLES)).min(1)),
});

async function startIngestion(documentId: string) {
  await db.delete(ingestionJobs).where(eq(ingestionJobs.documentId, documentId));
  await db.update(documents).set({ status: "queued", error: null, updatedAt: new Date() }).where(eq(documents.id, documentId));
  const jobId = await enqueueIngest(documentId);
  return jobId;
}

// ------------------------------------------------------------------ upload
documentRoutes.post("/", verifyToken, requireRole("admin", "editor"), upload.single("file"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "Field 'file' wajib diisi");
  const meta = metaSchema.parse(req.body);
  const ext = extname(req.file.originalname).toLowerCase();
  const buffer = readFileSync(req.file.path);
  const checksum = createHash("sha256").update(buffer).digest("hex");

  // Deduplikasi: file yang persis sama tidak diproses dua kali
  const [dup] = await db.select({ id: documents.id, title: documents.title }).from(documents).where(eq(documents.checksum, checksum));
  if (dup) {
    rmSync(req.file.path, { force: true });
    throw new HttpError(409, `Dokumen yang sama sudah ada: "${dup.title}"`, { documentId: dup.id });
  }

  // Versioning: judul sama = versi baru; versi lama dihapus dari index
  const title = meta.title ?? req.file.originalname.replace(/\.[^.]+$/, "");
  const previous = await db.select().from(documents).where(eq(documents.title, title)).orderBy(desc(documents.version));
  const version = (previous[0]?.version ?? 0) + 1;

  const id = randomUUID();
  const storagePath = join(uploadDir, `${id}${ext}`);
  renameSync(req.file.path, storagePath);

  const [doc] = await db
    .insert(documents)
    .values({
      id,
      title,
      category: meta.category,
      accessRoles: meta.accessRoles,
      filename: req.file.originalname,
      mimeType: ALLOWED_TYPES[ext]!,
      storagePath,
      sizeBytes: req.file.size,
      checksum,
      version,
      uploadedBy: req.user!.id,
    })
    .returning();
  for (const old of previous) {
    await db.delete(documents).where(eq(documents.id, old.id));
    rmSync(old.storagePath, { force: true });
  }

  const jobId = await startIngestion(doc!.id);
  res.status(201).json({ ...doc, jobId, replacedVersions: previous.length });
});

// ------------------------------------------------------------------ list & detail
documentRoutes.get("/", verifyToken, requireRole("admin", "editor"), async (_req, res) => {
  res.json(await db.select().from(documents).orderBy(desc(documents.createdAt)));
});

documentRoutes.get("/:id", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const [doc] = await db.select().from(documents).where(eq(documents.id, String(req.params.id)));
  if (!doc) throw new HttpError(404, "Dokumen tidak ditemukan");
  res.json(doc);
});

/** Progres per tahap pipeline; dipolling oleh dashboard. */
documentRoutes.get("/:id/jobs", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const [doc] = await db.select().from(documents).where(eq(documents.id, String(req.params.id)));
  if (!doc) throw new HttpError(404, "Dokumen tidak ditemukan");
  const jobs = await db.select().from(ingestionJobs).where(eq(ingestionJobs.documentId, doc.id)).orderBy(asc(ingestionJobs.stageOrder));
  res.json({ document: doc, jobs });
});

/** Pratinjau chunk hasil pipeline (untuk memeriksa chunking dan masking PII). */
documentRoutes.get("/:id/chunks", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const rows = await db
    .select({
      id: chunks.id,
      chunkIndex: chunks.chunkIndex,
      content: chunks.content,
      tokenCount: chunks.tokenCount,
      metadata: chunks.metadata,
      embeddingModel: chunks.embeddingModel,
    })
    .from(chunks)
    .where(eq(chunks.documentId, String(req.params.id)))
    .orderBy(asc(chunks.chunkIndex))
    .limit(500);
  res.json(rows);
});

/** Unduh file asli. Boleh untuk semua role yang ada di access_roles dokumen (dipakai link sitasi). */
documentRoutes.get("/:id/file", verifyToken, async (req, res) => {
  const [doc] = await db.select().from(documents).where(eq(documents.id, String(req.params.id)));
  if (!doc || !doc.accessRoles.includes(req.user!.role)) throw new HttpError(404, "Dokumen tidak ditemukan");
  res.type(doc.mimeType).sendFile(doc.storagePath);
});

const patchSchema = z.object({
  title: z.string().min(3).optional(),
  category: z.string().optional(),
  accessRoles: z.array(z.enum(ROLES)).min(1).optional(),
});

documentRoutes.patch("/:id", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const body = patchSchema.parse(req.body);
  const [doc] = await db.update(documents).set({ ...body, updatedAt: new Date() }).where(eq(documents.id, String(req.params.id))).returning();
  if (!doc) throw new HttpError(404, "Dokumen tidak ditemukan");
  res.json(doc);
});

documentRoutes.post("/:id/reprocess", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const [doc] = await db.select().from(documents).where(eq(documents.id, String(req.params.id)));
  if (!doc) throw new HttpError(404, "Dokumen tidak ditemukan");
  const jobId = await startIngestion(doc.id);
  res.json({ success: true, jobId });
});

documentRoutes.delete("/:id", verifyToken, requireRole("admin", "editor"), async (req, res) => {
  const [doc] = await db.delete(documents).where(eq(documents.id, String(req.params.id))).returning();
  if (doc) rmSync(doc.storagePath, { force: true });
  res.status(204).end();
});
