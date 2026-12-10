/**
 * Cek cepat provider model di .env sebelum kelas (oMLX, Hugging Face, Ollama, TEI, vLLM, OpenAI).
 *   bun run model:check
 *
 * Menguji: (1) chat completion ke LLM_*, (2) embeddings ke EMBEDDING_* dan dimensinya
 * harus sama dengan EMBEDDING_DIMENSIONS (kolom chunks.embedding = 1024).
 * Sengaja memanggil SDK openai langsung (bukan chat()/embed()) agar bisa dijalankan
 * di branch mana pun, termasuk main yang fungsinya masih TODO.
 */
import { OpenAI } from "../packages/shared/src/ai";
import { config } from "../packages/shared/src/config";

let failed = false;
const mask = (k: string) => (k ? `${k.slice(0, 5)}…(${k.length} karakter)` : "(kosong)");

async function step(name: string, fn: () => Promise<string>) {
  const t0 = performance.now();
  try {
    const info = await fn();
    console.log(`OK    ${name} (${Math.round(performance.now() - t0)} ms) ${info}`);
  } catch (err) {
    failed = true;
    const e = err as { status?: number; message?: string };
    console.log(`GAGAL ${name}: ${e.status ?? ""} ${e.message ?? String(err)}`);
    if (e.status === 401 || e.status === 403) console.log("      -> cek API key / izin token (HF: fine-grained, 'Make calls to Inference Providers').");
    if (e.status === 402) console.log("      -> kredit habis. HF: akun gratis tidak punya kredit bulanan; perlu PRO atau beli kredit.");
    if (e.status === 404) console.log("      -> endpoint atau nama model tidak dikenal provider ini. Lihat docs/model-providers.md.");
    if (e.status === 429) console.log("      -> rate limit. Kurangi EMBEDDING_BATCH_SIZE atau beri jeda antar peserta.");
  }
}

console.log(`LLM       : ${config.LLM_BASE_URL}  model=${config.LLM_MODEL}  key=${mask(config.LLM_API_KEY)}`);
console.log(`Embedding : ${config.EMBEDDING_BASE_URL}  model=${config.EMBEDDING_MODEL}  key=${mask(config.EMBEDDING_API_KEY)}\n`);

const llm = new OpenAI({ baseURL: config.LLM_BASE_URL, apiKey: config.LLM_API_KEY || "not-needed", maxRetries: 1 });
const emb = new OpenAI({ baseURL: config.EMBEDDING_BASE_URL, apiKey: config.EMBEDDING_API_KEY || "not-needed", maxRetries: 1 });

await step("chat", async () => {
  const res = await llm.chat.completions.create({
    model: config.LLM_MODEL,
    messages: [{ role: "user", content: "Jawab satu kalimat: apa itu tabungan berjangka?" }],
    max_tokens: 60,
    temperature: 0,
  });
  const text = (res.choices[0]?.message?.content ?? "").replace(/\s+/g, " ").slice(0, 80);
  return `model=${res.model} jawaban="${text}"`;
});

await step("embeddings", async () => {
  const res = await emb.embeddings.create({
    model: config.EMBEDDING_MODEL,
    input: ["kartu ATM saya hilang", "prosedur pemblokiran kartu debit"],
    encoding_format: "float",
    ...(config.EMBEDDING_MODEL.includes("text-embedding-3") ? { dimensions: config.EMBEDDING_DIMENSIONS } : {}),
  });
  const dims = res.data.map((d) => d.embedding.length);
  if (dims.some((d) => d !== config.EMBEDDING_DIMENSIONS)) {
    throw new Error(`dimensi ${dims.join(",")} != EMBEDDING_DIMENSIONS ${config.EMBEDDING_DIMENSIONS}; pilih model 1024 dimensi`);
  }
  const [a, b] = res.data.map((d) => d.embedding);
  const cos = a!.reduce((s, v, i) => s + v * b![i]!, 0) / (Math.hypot(...a!) * Math.hypot(...b!));
  return `dimensi=${dims[0]} cosine(ATM hilang, blokir kartu)=${cos.toFixed(3)}`;
});

process.exit(failed ? 1 : 0);
