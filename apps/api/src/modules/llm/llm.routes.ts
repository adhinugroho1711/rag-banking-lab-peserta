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

  if (mode === "plain") {
    const out = await chat([
      { role: "system", content: SYSTEM },
      { role: "user", content: message },
    ]);
    return res.json({ mode, answer: out.content, model: out.model, usage: out.usage, latencyMs: Date.now() - started });
  }

  if (mode === "structured") {
    const out = await chatJson(
      [
        { role: "system", content: `${SYSTEM} Klasifikasikan pesan nasabah berikut.` },
        { role: "user", content: message },
      ],
      triageSchema,
      "triage",
    );
    return res.json({ mode, data: out.data, model: out.model, usage: out.usage, latencyMs: Date.now() - started });
  }

  // mode === "tool": function/tool calling
  const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
    {
      type: "function",
      function: {
        name: "hitung_bunga_deposito",
        description: "Menghitung estimasi bunga deposito (bunga sederhana, sebelum pajak).",
        parameters: {
          type: "object",
          properties: {
            pokok: { type: "number", description: "Nominal deposito dalam rupiah" },
            suku_bunga_tahunan: { type: "number", description: "Suku bunga per tahun dalam persen, mis. 4.5" },
            tenor_bulan: { type: "integer", description: "Tenor dalam bulan" },
          },
          required: ["pokok", "suku_bunga_tahunan", "tenor_bulan"],
        },
      },
    },
  ];
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: message },
  ];
  const first = await llmClient.chat.completions.create({ model: config.LLM_MODEL, messages, tools });
  const assistant = first.choices[0]!.message;
  const toolCalls = assistant.tool_calls ?? [];
  if (toolCalls.length === 0) {
    return res.json({ mode, answer: assistant.content, toolCalls: [], model: first.model, latencyMs: Date.now() - started });
  }

  messages.push(assistant);
  const executed = [];
  for (const call of toolCalls) {
    if (call.type !== "function") continue;
    const args = JSON.parse(call.function.arguments || "{}");
    const bunga = (args.pokok * (args.suku_bunga_tahunan / 100) * args.tenor_bulan) / 12;
    const result = { bunga_kotor: Math.round(bunga), pajak_20_persen: Math.round(bunga * 0.2), bunga_bersih: Math.round(bunga * 0.8) };
    executed.push({ name: call.function.name, args, result });
    messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
  }
  const final = await llmClient.chat.completions.create({ model: config.LLM_MODEL, messages, tools });
  res.json({
    mode,
    answer: stripThink(final.choices[0]!.message.content ?? ""),
    toolCalls: executed,
    model: final.model,
    latencyMs: Date.now() - started,
  });
});
