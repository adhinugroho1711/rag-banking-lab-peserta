import OpenAI from "openai";
import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { extractJson, type ChatMessage } from "@rag/shared/ai";

/**
 * Model KHUSUS untuk jalur data nasabah (Lab 4).
 *
 * Pertanyaan dan data nasabah tidak boleh keluar ke provider cloud, jadi jalur ini memakai
 * endpoint OpenAI-compatible terpisah (default: Ollama di laptop) dan MENOLAK berjalan
 * bila endpoint-nya bukan alamat lokal/jaringan internal.
 *
 *   CUSTOMER_LLM_BASE_URL=http://localhost:11434/v1     (Docker: http://host.docker.internal:11434/v1)
 *   CUSTOMER_LLM_MODEL=qwen2.5:7b-instruct
 */
const env = z
  .object({
    CUSTOMER_LLM_BASE_URL: z.string().url().default("http://localhost:11434/v1"),
    CUSTOMER_LLM_API_KEY: z.string().default("ollama"),
    CUSTOMER_LLM_MODEL: z.string().default("qwen2.5:7b-instruct"),
  })
  .parse(process.env);

/** true jika host adalah localhost, nama service Docker, *.local/*.internal, atau IP privat. */
export function isPrivateEndpoint(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (["localhost", "127.0.0.1", "::1", "host.docker.internal", "ollama", "vllm", "lmstudio"].includes(host)) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  const m = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export const localModelInfo = {
  baseURL: env.CUSTOMER_LLM_BASE_URL,
  model: env.CUSTOMER_LLM_MODEL,
  isPrivate: isPrivateEndpoint(env.CUSTOMER_LLM_BASE_URL),
};

function assertPrivate() {
  if (!localModelInfo.isPrivate) {
    throw new Error(
      `CUSTOMER_LLM_BASE_URL (${localModelInfo.baseURL}) bukan endpoint lokal. ` +
        "Jalur data nasabah hanya boleh memakai model lokal (mis. Ollama).",
    );
  }
}

/** Bungkus error koneksi/HTTP agar menyebut URL dan model (pesan bawaan SDK hanya "Connection error."). */
export function explainLocalError(err: unknown): Error {
  const where = `model lokal ${env.CUSTOMER_LLM_MODEL} di ${env.CUSTOMER_LLM_BASE_URL}`;
  if (err instanceof OpenAI.APIConnectionError) {
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    return new Error(
      `Tidak bisa terhubung ke ${where}: ${cause?.code ?? cause?.message ?? err.message}. ` +
        "Cek server model berjalan, port benar, dan di Docker pakai host.docker.internal (bukan localhost).",
      { cause: err },
    );
  }
  if (err instanceof OpenAI.APIError) return new Error(`${where} mengembalikan HTTP ${err.status}: ${err.message}`, { cause: err });
  return err instanceof Error ? err : new Error(String(err));
}

/** Qwen3 dan model "reasoning" lain bisa menulis <think>...</think> sebelum JSON. */
const stripThink = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

const client = new OpenAI({ baseURL: env.CUSTOMER_LLM_BASE_URL, apiKey: env.CUSTOMER_LLM_API_KEY, maxRetries: 1, timeout: 120_000 });

/** Sama seperti chatJson() di @rag/shared/ai, tetapi selalu ke model lokal. */
export async function localJson<T extends z.ZodType>(messages: ChatMessage[], schema: T, name = "output"): Promise<{ data: z.infer<T> }> {
  assertPrivate();
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  let res: OpenAI.Chat.Completions.ChatCompletion;
  try {
    res = await client.chat.completions.create({
      model: env.CUSTOMER_LLM_MODEL,
      messages,
      temperature: 0,
      response_format: { type: "json_schema", json_schema: { name, schema: jsonSchema, strict: false } },
    });
  } catch (err) {
    // server yang tidak mendukung json_schema biasanya membalas 400/422: coba json_object
    if (!(err instanceof OpenAI.APIError) || err.status === undefined || ![400, 422].includes(err.status)) throw explainLocalError(err);
    try {
      res = await client.chat.completions.create({
        model: env.CUSTOMER_LLM_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: `Balas HANYA dengan JSON valid sesuai JSON Schema berikut:\n${JSON.stringify(jsonSchema)}` }, ...messages],
      });
    } catch (err2) {
      throw explainLocalError(err2);
    }
  }
  const raw = stripThink(res.choices[0]?.message?.content ?? "{}");
  return { data: schema.parse(JSON.parse(extractJson(raw))) };
}

/** Model LangChain (streaming) untuk node generate saat pertanyaan menyentuh data nasabah. */
export function createLocalChatModel(opts: { temperature?: number; streaming?: boolean } = {}) {
  assertPrivate();
  return new ChatOpenAI({
    model: env.CUSTOMER_LLM_MODEL,
    apiKey: env.CUSTOMER_LLM_API_KEY,
    temperature: opts.temperature ?? 0.1,
    streaming: opts.streaming ?? false,
    configuration: { baseURL: env.CUSTOMER_LLM_BASE_URL },
  });
}
