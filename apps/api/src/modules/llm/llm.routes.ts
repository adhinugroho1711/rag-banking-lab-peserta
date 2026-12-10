import { Router } from "express";
import { z } from "zod";
import type OpenAI from "openai";
import { chat, chatJson, llmClient, modelInfo, stripThink } from "@rag/shared/ai";
import { config } from "@rag/shared/config";
import { verifyToken } from "../../lib/auth";

/**
 * Lab 1: endpoint LLM pertama (belum RAG).
 * POST /api/llm/chat { message, mode: "plain" | "structured" | "tool" }
 */
export const llmRoutes = Router();
llmRoutes.use(verifyToken);

llmRoutes.get("/info", (_req, res) => res.json(modelInfo));

const bodySchema = z.object({
  message: z.string().min(1).max(4000),
  mode: z.enum(["plain", "structured", "tool"]).default("plain"),
});

/** Skema structured output: klasifikasi pertanyaan nasabah. */
export const triageSchema = z.object({
  kategori: z.enum(["rekening", "kartu_kredit", "kredit", "transfer", "pengaduan", "lainnya"]),
  ringkasan: z.string().describe("Ringkasan pertanyaan dalam satu kalimat"),
  sentimen: z.enum(["positif", "netral", "negatif"]),
  perlu_eskalasi: z.boolean().describe("true jika perlu diteruskan ke petugas manusia"),
  jawaban_awal: z.string().describe("Draf jawaban singkat yang sopan"),
});

const SYSTEM = "Anda asisten layanan nasabah Bank Nusantara (bank fiktif). Jawab dalam Bahasa Indonesia, singkat dan sopan.";

llmRoutes.post("/chat", async (req, res) => {
  const { message, mode } = bodySchema.parse(req.body);
  const started = Date.now();

  // TODO Lab 1: implementasikan 3 mode (plain, structured, tool) memakai chat(), chatJson(), dan llmClient.
  // Lihat docs/labs/lab-1.md langkah 5-7.
  void chat; void chatJson; void llmClient; void config; void started;
  throw new Error("TODO Lab 1: implementasikan POST /api/llm/chat");
});
