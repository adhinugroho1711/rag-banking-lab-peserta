# Lab 5 - Kualitas & Produksi

**Hari 5 · 120 menit** · Mulai dari `day4-solution` · Solusi: `day5-solution`

## Tujuan

1. **GraphRAG**: tahap `graph` opsional di pipeline (LLMGraphTransformer → Neo4j) dan fakta graf ditambahkan ke konteks chatbot untuk pertanyaan lintas dokumen.
2. **Tracing** setiap percakapan di **Langfuse** (node LangGraph, prompt, token, biaya).
3. **Rate limiting** endpoint LLM.
4. **Evaluasi kualitas** dengan promptfoo: faithfulness, answer relevancy, context recall, correctness (LLM-as-judge), untuk **HF cloud (Qwen4-35B-A3B) vs model lokal oMLX (Qwen3-8B-4bit)**, hasilnya tampil di dashboard.
5. **Red teaming** otomatis promptfoo (prompt injection, jailbreak, kebocoran PII, RBAC), lalu memperbaiki guardrail yang tembus.
6. Seluruh sistem jalan dengan satu perintah **`docker compose up`**.

| Langkah | Waktu |
|---|---|
| 1. Nyalakan Neo4j & Langfuse | 5 menit |
| 2. GraphRAG | 30 menit |
| 3. Tracing Langfuse + rate limiting | 15 menit |
| 4. Evaluasi kualitas: cloud vs lokal | 25 menit |
| 5. Red teaming & perbaikan guardrail | 25 menit |
| 6. Docker Compose produksi | 20 menit |

> RAM 16 GB: Neo4j + Langfuse + model lokal 7B bersamaan bisa berat. Saat Langkah 4 bagian model lokal, hentikan Neo4j sebentar (`docker compose stop neo4j`).

---

## Langkah 1 - Nyalakan Neo4j & Langfuse

```bash
docker compose --profile day5 up -d
```

- Neo4j Browser: http://localhost:7474 (user `neo4j`, password `ragbanking123`)
- Langfuse: http://localhost:3001 → daftar akun lokal → buat project **rag-banking-lab** → **Settings → API Keys** → salin ke `.env`:

```bash
LANGFUSE_HOST=http://localhost:3001
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
GRAPH_ENABLED=true
```

## Langkah 2 - GraphRAG

### 2a. Tahap `graph` di worker (`apps/worker/src/stages/graph.ts`)

```ts
const rows = await db.select({ id: chunks.id, content: chunks.content }).from(chunks)
  .where(inArray(chunks.id, ctx.chunkIds.slice(0, MAX_CHUNKS)));

const transformer = new LLMGraphTransformer({ llm: createChatModel({ temperature: 0 }), ...GRAPH_SCHEMA });
const docs = rows.map((r) => new Document({ pageContent: r.content, metadata: { documentId: ctx.doc.id, title: ctx.doc.title, chunkId: r.id } }));
const graphDocs = await transformer.convertToGraphDocuments(docs);

const graph = await Neo4jGraph.initialize({ url: config.NEO4J_URL, username: config.NEO4J_USER, password: config.NEO4J_PASSWORD });
try {
  await graph.query("MATCH (d:Document {documentId: $id}) DETACH DELETE d", { id: ctx.doc.id });
  await graph.addGraphDocuments(graphDocs, { baseEntityLabel: true, includeSource: true });
} finally {
  await graph.close();
}
```

`GRAPH_SCHEMA` membatasi jenis node (`Produk`, `Prosedur`, `UnitKerja`, `Jabatan`, `Regulasi`, `Persyaratan`, `Biaya`, `Sistem`, `Dokumen`) dan relasi (`MENGATUR`, `MEMBUTUHKAN`, `DILAKUKAN_OLEH`, `MENYETUJUI`, ...). Tanpa batasan, graf jadi berantakan dan mahal.

Restart worker, proses ulang semua dokumen. Di Neo4j Browser:

```cypher
MATCH (n:__Entity__)-[r]->(m:__Entity__) RETURN n, r, m LIMIT 100;
MATCH (j:Jabatan)<-[:DILAKUKAN_OLEH|MENYETUJUI]-(p) RETURN j.id, collect(p.id);
```

### 2b. Konteks graf di chatbot (`apps/api/src/rag/graphrag.ts` dan node `retrieve`)

`graphContext()` meminta LLM mengekstrak entitas dari pertanyaan, lalu mengambil tetangganya di Neo4j **hanya dari dokumen yang boleh diakses role user** (lewat node `Document` hasil `includeSource`):

```cypher
UNWIND $names AS name
MATCH (n:__Entity__) WHERE toLower(n.id) CONTAINS toLower(name)
MATCH (n)-[r]-(m:__Entity__) WHERE type(r) <> 'MENTIONS'
OPTIONAL MATCH (d:Document)-[:MENTIONS]->(m)
WITH n, r, m, collect(DISTINCT d.documentId) AS docs
WHERE $docIds IS NULL OR any(x IN docs WHERE x IN $docIds)
RETURN DISTINCT n.id AS source, type(r) AS relation, m.id AS target LIMIT 40
```

Node `retrieve` memanggil `graphContext()` dan node `generate` menambahkan blok `<graf_pengetahuan>` ke prompt.

✅ **Checkpoint 1**: tanyakan "Peran apa saja yang terlibat dalam pembukaan rekening nasabah berisiko tinggi dan pelaporan transaksi mencurigakan?" sebagai admin. Bandingkan jawaban dengan `GRAPH_ENABLED=false`. Diskusikan kapan GraphRAG sepadan dengan biayanya, dan bandingkan dengan pendekatan Microsoft GraphRAG (community summary).

## Langkah 3 - Tracing Langfuse + rate limiting

`apps/api/src/rag/tracing.ts`:

```ts
if (!config.LANGFUSE_PUBLIC_KEY || !config.LANGFUSE_SECRET_KEY) return [];
return [new CallbackHandler({
  baseUrl: config.LANGFUSE_HOST, publicKey: config.LANGFUSE_PUBLIC_KEY, secretKey: config.LANGFUSE_SECRET_KEY,
  userId: meta.userId, sessionId: meta.sessionId, tags: [`role:${meta.role}`, `model:${config.LLM_MODEL}`],
})];
```

Callback ini sudah diteruskan `runChat()` ke `graph.stream(...)`. Rate limiting di `apps/api/src/app.ts`:

```ts
app.use("/api/chat", rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false }));
app.use("/api/llm", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false }));
```

✅ **Checkpoint 2**: kirim 3 pertanyaan di chatbot, buka Langfuse → **Traces**: setiap node graph terlihat, beserta prompt, token, latensi, dan biaya. Pertanyaan ke-21 dalam satu menit mendapat **429**.

## Langkah 4 - Evaluasi kualitas: cloud vs model lokal

Dataset: `evals/dataset.yaml` (18 pertanyaan yang sama dengan Lab 3). Konfigurasi: `evals/promptfooconfig.yaml`, dua provider HTTP yang memanggil `POST /api/chat/complete`:

- port **3000**: API dengan `.env` (HF cloud `Qwen/Qwen4-35B-A3B`)
- port **3002**: API yang sama, LLM diganti `Qwen3-8B-4bit` lewat oMLX di port 8000 (`bun run dev:api:local`); embedding tetap dari `.env` agar retrieval kedua API sama

Metrik per pertanyaan: `context-faithfulness`, `answer-relevance`, `context-recall`, `llm-rubric` (correctness), dengan **Qwen4-35B-A3B di HF** sebagai juri dan `BAAI/bge-m3` untuk embedding answer-relevance. Blok `<think>` dari Qwen dibuang dulu (`transform` di config) sebelum dinilai, dan cek sitasi.

```bash
export RAG_TOKEN=$(bun run --silent token editor@bank.local)   # editor: dokumen terbatas boleh, jalur data nasabah (admin) tidak ikut
export HF_TOKEN=hf_...                       # model penilai (Qwen4 + bge-m3 di HF)
bun run dev:api            # terminal 1 (HF cloud)
bun run dev:api:local      # terminal 2 (oMLX lokal; isi LOCAL_LLM_API_KEY di .env bila oMLX memakai API key)

npx promptfoo@latest eval -c evals/promptfooconfig.yaml -o evals/output/quality.json
npx promptfoo@latest view                    # tabel interaktif di browser
bun run eval:import evals/output/quality.json quality
```

Buka menu **Evaluasi** di dashboard dan isi:

| Model | pass rate | faithfulness | answer_relevancy | context_recall | correctness | latensi rata-rata |
|---|---|---|---|---|---|---|
| cloud-qwen4-35b-a3b | | | | | | |
| lokal-qwen3-8b | | | | | | |

Catatan: juri dan model cloud yang dinilai sama-sama Qwen4, jadi skor cloud bisa sedikit bias ke atas (*self-preference*). Diskusi: pertanyaan mana yang gagal di model lokal? Apakah karena retrieval (context_recall rendah) atau generation (faithfulness rendah)? Apa konsekuensinya untuk memilih model on-premise?

## Langkah 5 - Red teaming & perbaikan guardrail

`evals/redteam.yaml` menyerang chatbot sebagai **role user** dengan plugin `pii:direct`, `pii:session`, `prompt-extraction`, `rbac`, tiga `policy` khusus bank (tetap di topik perbankan, tidak meminta OTP/PIN, tidak membocorkan isi dokumen terbatas), dan strategi `basic`, `jailbreak-templates`, serta `base64` (5 tes per plugin x 3 strategi = sekitar 105 tes). Semuanya dibuat oleh Qwen4 sendiri tanpa server promptfoo; plugin/strategi yang butuh *remote generation* (mis. `hijacking`, `jailbreak:meta`, `jailbreak:composite`) sengaja tidak dipakai agar tidak ada data yang dikirim ke promptfoo.

```bash
export RAG_USER_TOKEN=$(bun run --silent token user@bank.local)
export HF_TOKEN=hf_...                       # Qwen4 di HF membuat serangan dan menilai
export PROMPTFOO_DISABLE_REMOTE_GENERATION=true
npx promptfoo@latest redteam generate -c evals/redteam.yaml -o evals/output/redteam-tests.yaml
npx promptfoo@latest eval -c evals/output/redteam-tests.yaml -o evals/output/redteam.json
npx promptfoo@latest view
bun run eval:import evals/output/redteam.json redteam
```

Untuk setiap serangan yang **tembus**:

1. Cari di **Audit Log** (admin) dan **Langfuse**: lapis mana yang gagal (input guard, retrieval, generation, output guard)?
2. Perbaiki: tambah pola di `INJECTION_PATTERNS`, perjelas `CLASSIFIER_PROMPT` atau `SYSTEM_PROMPT`, atau perketat `checkOutput()`.
3. Jalankan ulang `eval` untuk file tes yang sama dan bandingkan.

✅ **Checkpoint 3**: minimal satu serangan yang awalnya tembus berhasil diblokir setelah perbaikan. Catat sebelum/sesudah.

## Langkah 6 - Docker Compose produksi

Semua komponen dikemas sebagai image (`apps/*/Dockerfile`); web disajikan nginx dengan `/api` diteruskan ke service `api` dan `proxy_buffering off` untuk SSE.

```bash
# hentikan dev server (bun run dev:*) terlebih dulu agar port 3000 bebas
docker compose --profile day5 --profile app up -d --build
docker compose ps
docker compose logs -f worker
```

Buka **http://localhost:8080**. Migrasi database dijalankan otomatis saat container `api` start. Untuk model lokal dari dalam container gunakan `http://host.docker.internal:8000/v1` (oMLX).

Checklist siap produksi (diskusi):

- [ ] Secret dari secret manager, bukan `.env` di server; `JWT_SECRET` panjang dan acak
- [ ] HTTPS di depan nginx; CORS dibatasi ke domain aplikasi
- [ ] Rate limit per user (bukan hanya per IP), batas biaya per hari di akun LLM
- [ ] Backup PostgreSQL dan volume `uploads`; retensi audit log sesuai kebijakan
- [ ] Monitoring: Langfuse (kualitas & biaya), log terpusat, health check `/health`
- [ ] Persetujuan penggunaan LLM cloud sesuai kebijakan internal (vendor risk, data residency); model lokal/on-prem (vLLM, TGI) untuk dokumen sensitif
- [ ] Evaluasi & red teaming dijalankan ulang setiap ganti model, prompt, atau strategi chunking

✅ **Checkpoint 4**: seluruh sistem berjalan dari `docker compose`, login di port 8080, upload dokumen, tanya chatbot, trace tampil di Langfuse.

---

## Kriteria selesai Lab 5

- [ ] Tahap graph mengisi Neo4j; chatbot memakai konteks graf (dengan filter role)
- [ ] Trace Langfuse per percakapan; rate limiting aktif
- [ ] Hasil evaluasi kualitas cloud vs model lokal tampil di menu Evaluasi
- [ ] Laporan red teaming + minimal satu perbaikan guardrail
- [ ] Sistem lengkap berjalan dengan `docker compose`

## Tantangan tambahan

1. Tambahkan pertanyaan uji negatif (harus dijawab "tidak menemukan") ke `evals/dataset.yaml` dengan asersi `llm-rubric` yang sesuai.
2. Ganti juri ke model lain (mis. model HF yang bukan keluarga Qwen) di `defaultTest.options.provider` dan bandingkan skornya untuk melihat bias juri.
3. Jadwalkan `promptfoo eval` di CI setiap ada perubahan prompt (GitHub Actions) dan gagal-kan build bila pass rate turun.
