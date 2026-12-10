import OpenAI from "openai";
import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { config } from "./config";

/** Diekspor ulang agar script di root (mis. scripts/model-check.ts) memakai SDK yang sama. */
export { OpenAI };

/**
 * Lapisan model AI OpenAI-compatible.
 *
 * SEMUA pemanggilan LLM dan embedding di aplikasi lewat modul ini.
 * Provider (OpenAI, Ollama, LM Studio, vLLM, Hugging Face) dipilih lewat .env:
 *   LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
 *   EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL
 */

export type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;
export type ChatOptions = { temperature?: number; maxTokens?: number; model?: string };
export type ChatResult = { content: string; model: string; usage?: OpenAI.CompletionUsage };

export const modelInfo = {
  llm: { baseURL: config.LLM_BASE_URL, model: config.LLM_MODEL },
  embedding: { baseURL: config.EMBEDDING_BASE_URL, model: config.EMBEDDING_MODEL, dimensions: config.EMBEDDING_DIMENSIONS },
};

/** Client untuk chat completions. Hanya baseURL dan apiKey yang membedakan provider. */
export const llmClient = new OpenAI({
  baseURL: config.LLM_BASE_URL,
  apiKey: config.LLM_API_KEY || "not-needed",
  maxRetries: 5, // retry otomatis (dengan backoff) saat 429/5xx, penting untuk provider cloud dengan rate limit
});

/** Client untuk embeddings, dikonfigurasi terpisah dari LLM. */
export const embeddingClient = new OpenAI({
  baseURL: config.EMBEDDING_BASE_URL,
  apiKey: config.EMBEDDING_API_KEY || "not-needed",
  maxRetries: 5,
});

/** Panggil chat completion dan kembalikan teks jawaban. */
export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  const res = await llmClient.chat.completions.create({
    model: opts.model ?? config.LLM_MODEL,
    messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens,
  });
  return {
    content: stripThink(res.choices[0]?.message?.content ?? ""),
    model: res.model,
    usage: res.usage,
  };
}

/**
 * Structured output: minta jawaban JSON yang sesuai skema Zod.
 * 1) coba response_format json_schema (OpenAI, Ollama >= 0.5, vLLM)
 * 2) jika provider menolak, turun ke json_object + skema di system prompt
 * 3) selalu validasi ulang dengan Zod, karena model open-source tidak selalu patuh.
 */
export async function chatJson<T extends z.ZodType>(
  messages: ChatMessage[],
  schema: T,
  name = "output",
  opts: ChatOptions = {},
): Promise<{ data: z.infer<T>; model: string; usage?: OpenAI.CompletionUsage }> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const model = opts.model ?? config.LLM_MODEL;

  let res: OpenAI.Chat.Completions.ChatCompletion;
  try {
    res = await llmClient.chat.completions.create({
      model,
      messages,
      temperature: opts.temperature ?? 0,
      response_format: { type: "json_schema", json_schema: { name, schema: jsonSchema, strict: false } },
    });
  } catch (err) {
    if (!(err instanceof OpenAI.APIError) || err.status !== 400) throw err;
    res = await llmClient.chat.completions.create({
      model,
      temperature: opts.temperature ?? 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `Balas HANYA dengan JSON valid sesuai JSON Schema berikut:\n${JSON.stringify(jsonSchema)}` },
        ...messages,
      ],
    });
  }

  const raw = res.choices[0]?.message?.content ?? "{}";
  const data = schema.parse(JSON.parse(extractJson(raw)));
  return { data, model: res.model, usage: res.usage };
}

/**
 * Buang blok penalaran <think>...</think> yang ditulis model "reasoning" (mis. Qwen3, Qwen4)
 * sebelum jawaban. Blok yang belum ditutup (jawaban terpotong) ikut dibuang.
 */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").trim();
}

/**
 * Versi streaming dari stripThink(): panggil untuk setiap potongan token, hasilnya teks yang
 * aman ditampilkan. Isi <think> ditahan, termasuk tag yang terpotong di antara dua token.
 */
export function createThinkFilter(): (chunk: string) => string {
  const OPEN = "<think>";
  const CLOSE = "</think>";
  let buf = "";
  let inThink = false;
  return (chunk) => {
    buf += chunk;
    let out = "";
    while (buf) {
      const lower = buf.toLowerCase();
      if (inThink) {
        const end = lower.indexOf(CLOSE);
        if (end < 0) {
          buf = buf.slice(-(CLOSE.length - 1)); // sisakan kemungkinan "</thin" yang terpotong
          break;
        }
        buf = buf.slice(end + CLOSE.length).replace(/^\s+/, "");
        inThink = false;
        continue;
      }
      const start = lower.indexOf(OPEN);
      if (start >= 0) {
        out += buf.slice(0, start);
        buf = buf.slice(start + OPEN.length);
        inThink = true;
        continue;
      }
      const lt = buf.lastIndexOf("<");
      if (lt >= 0 && OPEN.startsWith(lower.slice(lt))) {
        out += buf.slice(0, lt); // tahan "<thi" sampai token berikutnya datang
        buf = buf.slice(lt);
        break;
      }
      out += buf;
      buf = "";
    }
    return out;
  };
}

/** Ambil blok JSON pertama dari teks (beberapa model membungkusnya dengan ```json). */
export function extractJson(text: string): string {
  text = stripThink(text);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced?.[1] ?? text;
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

/**
 * Embedding banyak teks sekaligus (dibatch).
 * - `dimensions` hanya dikirim ke model text-embedding-3-*; model lain
 *   (bge-m3, multilingual-e5-large) memang sudah 1024 dimensi.
 * - `encoding_format: "float"` dikirim eksplisit. Tanpa itu SDK openai meminta base64
 *   dan men-decode-nya; provider yang mengabaikan parameter ini (mengirim array float)
 *   akan menghasilkan vektor rusak dengan dimensi salah.
 */
export async function embed(texts: string[], batchSize = config.EMBEDDING_BATCH_SIZE): Promise<number[][]> {
  const out: number[][] = [];
  const sendDimensions = config.EMBEDDING_MODEL.includes("text-embedding-3");
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await embeddingClient.embeddings.create({
      model: config.EMBEDDING_MODEL,
      input: batch,
      encoding_format: "float",
      ...(sendDimensions ? { dimensions: config.EMBEDDING_DIMENSIONS } : {}),
    });
    for (const item of res.data.sort((a, b) => a.index - b.index)) {
      if (item.embedding.length !== config.EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Model ${config.EMBEDDING_MODEL} menghasilkan ${item.embedding.length} dimensi, ` +
            `sedangkan kolom chunks.embedding ${config.EMBEDDING_DIMENSIONS} dimensi.`,
        );
      }
      out.push(item.embedding);
    }
  }
  return out;
}

export async function embedOne(text: string): Promise<number[]> {
  const [v] = await embed([text]);
  return v!;
}

/**
 * Model chat versi LangChain (dipakai LangGraph di Lab 4 dan LLMGraphTransformer di Lab 5).
 * Memakai konfigurasi .env yang sama dengan llmClient.
 */
export function createChatModel(opts: { temperature?: number; streaming?: boolean } = {}) {
  return new ChatOpenAI({
    model: config.LLM_MODEL,
    apiKey: config.LLM_API_KEY || "not-needed",
    temperature: opts.temperature ?? 0.2,
    streaming: opts.streaming ?? false,
    configuration: { baseURL: config.LLM_BASE_URL },
  });
}
