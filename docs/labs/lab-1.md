# Lab 1 - Fondasi Sistem

**Hari 1 · 90 menit** · Mulai dari branch `main` · Solusi: `day1-solution`

## Tujuan

Di akhir lab ini:

1. Seluruh service berjalan (PostgreSQL + pgvector, Presidio, API, worker, web) dan Anda bisa login ke dashboard.
2. User management terlindungi **role** (`admin`, `editor`, `user`).
3. Modul **client model OpenAI-compatible** (`packages/shared/src/ai.ts`) selesai: satu openai SDK dengan `baseURL`, konfigurasi LLM dan embedding terpisah.
4. Endpoint **`POST /api/llm/chat`** bekerja dalam tiga mode: jawaban biasa, **structured output** (JSON divalidasi Zod), dan **tool calling**.
5. Endpoint yang sama dijalankan dengan **Hugging Face cloud (Qwen4-35B-A3B)** dan **model lokal oMLX (Qwen3-8B-4bit)** hanya dengan mengubah `.env`.

| Langkah | Waktu |
|---|---|
| 1. Setup dan menjalankan proyek | 20 menit |
| 2. Tur kode starter | 10 menit |
| 3. Middleware role | 10 menit |
| 4. Modul client model OpenAI-compatible | 20 menit |
| 5-6. Endpoint LLM: plain, structured, tool | 20 menit |
| 7. Ganti provider ke model lokal | 10 menit |

---

## Langkah 1 - Setup dan menjalankan proyek

```bash
git clone https://github.com/hendrosteven/rag-banking-lab-peserta.git
cd rag-banking-lab-peserta
cp .env.example .env
```

Buka `.env`, isi `LLM_API_KEY`, `EMBEDDING_API_KEY`, dan `HF_TOKEN` dengan token Hugging Face dari penyelenggara (default `.env.example` memakai HF cloud: `Qwen/Qwen4-35B-A3B` + `BAAI/bge-m3`). Cek koneksi dengan `bun run model:check`. **Jangan pernah commit `.env`** (sudah ada di `.gitignore`).

```bash
bun install
docker compose up -d          # postgres (pgvector) + presidio
docker compose ps             # tunggu postgres "healthy"
bun run db:migrate            # membuat semua tabel + extension vector
bun run db:seed               # 3 akun contoh
```

Jalankan tiga terminal:

```bash
bun run dev:api      # http://localhost:3000  dan Swagger di http://localhost:3000/docs
bun run dev:worker
bun run dev:web      # http://localhost:5173
```

Login di http://localhost:5173 dengan `admin@bank.local` / `Rahasia123!`.

✅ **Checkpoint 1**: dashboard terbuka, menu **User** menampilkan tiga akun. `GET http://localhost:3000/` mengembalikan nama model yang aktif.

## Langkah 2 - Tur kode starter

```
packages/shared/src/
  config.ts        konfigurasi .env yang divalidasi Zod
  db/schema.ts     SEMUA tabel: users, documents, ingestion_jobs, chunks, chat_sessions, chat_messages, audit_logs, eval_runs
  ai.ts            client model OpenAI-compatible   <- Lab 1
  queue.ts         antrean pg-boss                  <- dipakai Lab 2
apps/api/src/
  lib/auth.ts      verifyToken (dari create-kelaskoding-api), requireRole <- Lab 1
  modules/         auth, users, llm (Lab 1), documents (Lab 2), search (Lab 3), chat (Lab 4), audit, eval
  rag/             retriever (Lab 3), guardrails + graph LangGraph (Lab 4), graphrag + tracing (Lab 5)
apps/worker/src/   pipeline.ts (starter) + stages/ (Lab 2, 3, 5)
apps/web/src/      dashboard dan chatbot (starter; streaming chat di Lab 4)
```

Cari semua tugas hari ini:

```bash
grep -rn "TODO Lab 1" apps packages --include=*.ts --include=*.tsx
```

Perhatikan pola backend dari **create-kelaskoding-api**: Express 5 + Drizzle + JWT. Bedanya, kode lab dipecah per modul dan skema database ada di `packages/shared` karena dipakai bersama oleh API dan worker.

## Langkah 3 - Middleware role (`apps/api/src/lib/auth.ts`)

Saat ini semua user yang login bisa membuka daftar user. Coba: login sebagai `user@bank.local` di Swagger (`POST /api/auth/login`), klik **Authorize**, lalu panggil `GET /api/users`. Berhasil, padahal seharusnya tidak.

Lengkapi `requireRole`:

```ts
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ success: false, message: "Unauthorized" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: `Hanya untuk role: ${roles.join(", ")}` });
    }
    next();
  };
}
```

Lihat cara pakainya di `modules/users/users.routes.ts`: `userRoutes.use(verifyToken, requireRole("admin"))`.

✅ **Checkpoint 2**: `GET /api/users` dengan token `user@bank.local` mengembalikan **403**; dengan token admin mengembalikan daftar user.

## Langkah 4 - Modul client model OpenAI-compatible (`packages/shared/src/ai.ts`)

Prinsipnya: **seluruh aplikasi hanya memanggil model lewat modul ini**. Provider ditentukan oleh `baseURL` + `apiKey` + `model` dari `.env`.

### 4a. Dua client terpisah

```ts
export const llmClient = new OpenAI({
  baseURL: config.LLM_BASE_URL,
  apiKey: config.LLM_API_KEY || "not-needed",
  maxRetries: 5, // retry dengan backoff saat 429/5xx (provider cloud)
});

export const embeddingClient = new OpenAI({
  baseURL: config.EMBEDDING_BASE_URL,
  apiKey: config.EMBEDDING_API_KEY || "not-needed",
  maxRetries: 5,
});
```

> Kenapa dua client? Supaya chat bisa di cloud sementara embedding di laptop (atau sebaliknya). oMLX (tanpa API key diaktifkan), Ollama, dan LM Studio tidak memeriksa API key, tetapi SDK tetap membutuhkan string.

### 4b. `chat()`

```ts
export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  const res = await llmClient.chat.completions.create({
    model: opts.model ?? config.LLM_MODEL,
    messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens,
  });
  // stripThink(): buang blok <think>...</think> dari model reasoning seperti Qwen3 (sudah ada di ai.ts)
  return { content: stripThink(res.choices[0]?.message?.content ?? ""), model: res.model, usage: res.usage };
}
```

### 4c. `chatJson()` - structured output yang tahan banting

Model open-source tidak selalu mendukung `json_schema`. Strateginya berlapis:

```ts
export async function chatJson<T extends z.ZodType>(messages: ChatMessage[], schema: T, name = "output", opts: ChatOptions = {}) {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const model = opts.model ?? config.LLM_MODEL;

  let res: OpenAI.Chat.Completions.ChatCompletion;
  try {
    // 1) JSON Schema (OpenAI, Ollama >= 0.5, vLLM)
    res = await llmClient.chat.completions.create({
      model, messages, temperature: opts.temperature ?? 0,
      response_format: { type: "json_schema", json_schema: { name, schema: jsonSchema, strict: false } },
    });
  } catch (err) {
    if (!(err instanceof OpenAI.APIError) || err.status !== 400) throw err;
    // 2) provider tidak mendukung json_schema -> json_object + skema di system prompt
    res = await llmClient.chat.completions.create({
      model, temperature: opts.temperature ?? 0,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: `Balas HANYA dengan JSON valid sesuai JSON Schema berikut:\n${JSON.stringify(jsonSchema)}` }, ...messages],
    });
  }
  // 3) selalu validasi ulang dengan Zod
  const raw = res.choices[0]?.message?.content ?? "{}";
  const data = schema.parse(JSON.parse(extractJson(raw)));
  return { data, model: res.model, usage: res.usage };
}
```

`embed()` dibiarkan TODO untuk Lab 3.

## Langkah 5 - Endpoint `POST /api/llm/chat` mode plain dan structured

Buka `apps/api/src/modules/llm/llm.routes.ts`. Skema `triageSchema` (klasifikasi pesan nasabah) sudah disediakan. Ganti blok TODO dengan:

```ts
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
```

Uji di dashboard menu **LLM Playground** atau Swagger.

✅ **Checkpoint 3**: mode `structured` mengembalikan JSON dengan `kategori`, `sentimen`, `perlu_eskalasi`, `jawaban_awal`. Coba pesan bernada marah; apakah `perlu_eskalasi` menjadi `true`?

## Langkah 6 - Tool calling

Masih di file yang sama, tambahkan mode `tool`. Alurnya: (1) kirim pesan + definisi tool, (2) model mengembalikan `tool_calls`, (3) aplikasi **menjalankan fungsinya sendiri**, (4) hasilnya dikirim balik sebagai pesan `role: "tool"`, (5) model menyusun jawaban akhir.

```ts
const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [{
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
}];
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
res.json({ mode, answer: stripThink(final.choices[0]!.message.content ?? ""), toolCalls: executed, model: final.model, latencyMs: Date.now() - started });
```

✅ **Checkpoint 4**: pertanyaan "Kalau saya deposito 50 juta dengan bunga 4,25% selama 6 bulan, dapat bunga berapa?" menghasilkan `toolCalls` dengan `bunga_kotor` 1.062.500.

> Diskusi: kenapa perhitungan uang tidak boleh diserahkan ke LLM?

## Langkah 7 - Ganti provider ke model lokal (oMLX)

Model `Qwen3-8B-4bit` sudah diunduh di oMLX sebelum kelas (cek `curl http://localhost:8000/v1/models`). Ubah **hanya** bagian LLM di `.env`:

```bash
LLM_BASE_URL=http://localhost:8000/v1
LLM_API_KEY=omlx            # atau API key oMLX bila diaktifkan di Settings
LLM_MODEL=Qwen3-8B-4bit
```

> Qwen3 bisa menulis penalaran di `<think>...</think>` sebelum jawaban. Bandingkan hasilnya dengan menambahkan `/no_think` di akhir pesan.

Restart `bun run dev:api`, lalu ulangi ketiga mode di LLM Playground. Catat di tabel:

| Mode | HF cloud Qwen4-35B-A3B (latensi, hasil) | oMLX lokal Qwen3-8B-4bit (latensi, hasil) |
|---|---|---|
| plain | | |
| structured | | |
| tool | | |

Opsional:

Opsional: muat model MLX lain dari Hugging Face di oMLX (mis. keluarga Llama atau Gemma versi 4-bit), lalu ganti `LLM_MODEL` dengan ID-nya. Cek lisensinya di halaman model.

Catatan: Qwen4-35B-A3B di HF cloud juga model open-source, tetapi datanya tetap keluar ke pihak ketiga (HF + provider). Token HF harus *fine-grained* dengan izin **Make calls to Inference Providers** dan akun perlu kredit.

Kembalikan `.env` ke HF cloud setelah selesai (Lab 2-4 memakai HF cloud sebagai default).

✅ **Checkpoint 5**: Anda bisa menjelaskan perbedaan kualitas, latensi, dan privasi data antara model cloud dan model lokal, tanpa mengubah satu baris kode pun.

---

## Kriteria selesai Lab 1

- [ ] Semua service berjalan, login dashboard berhasil
- [ ] `requireRole` aktif (user biasa mendapat 403 di `/api/users`)
- [ ] `ai.ts`: `llmClient`, `embeddingClient`, `chat()`, `chatJson()`
- [ ] `POST /api/llm/chat` mode plain, structured, tool berjalan
- [ ] Endpoint yang sama diuji dengan HF cloud dan model lokal oMLX

## Tantangan tambahan

1. Tambahkan mode `stream` yang memakai `stream: true` dan cetak token ke console.
2. Buat tool kedua `cek_kurs` (data dummy) dan lihat apakah model memilih tool yang benar.
3. Hitung biaya per request dari `usage` (harga per 1 juta token) dan tampilkan di respons.
