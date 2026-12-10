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

// TODO Lab 1: buat client OpenAI-compatible untuk LLM dan embedding,
// lalu implementasikan chat() dan chatJson(). Lihat docs/labs/lab-1.md langkah 4.
export const llmClient = null as unknown as OpenAI;
export const embeddingClient = null as unknown as OpenAI;

export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  throw new Error("TODO Lab 1: implementasikan chat()");
}

export async function chatJson<T extends z.ZodType>(
  messages: ChatMessage[],
  schema: T,
  name = "output",
  opts: ChatOptions = {},
): Promise<{ data: z.infer<T>; model: string; usage?: OpenAI.CompletionUsage }> {
  throw new Error("TODO Lab 1: implementasikan chatJson()");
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

export async function embed(texts: string[], batchSize = config.EMBEDDING_BATCH_SIZE): Promise<number[][]> {
  // TODO Lab 3: panggil embeddingClient.embeddings.create() per batch. Lihat docs/labs/lab-3.md langkah 1.
  throw new Error("TODO Lab 3: implementasikan embed()");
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
