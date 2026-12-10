# Lab 3 - Indexing & Retrieval

**Hari 3 · 105 menit** · Mulai dari `day2-solution` · Solusi: `day3-solution`

## Tujuan

1. Pipeline menyimpan **embedding** setiap chunk ke **pgvector** lewat client embedding OpenAI-compatible; model dipilih lewat `EMBEDDING_MODEL` dan dicatat per chunk.
2. Endpoint **`POST /api/search`** mendukung tiga mode: `vector`, `hybrid` (full-text PostgreSQL + vector, digabung RRF), dan `hybrid_rerank` (+ reranking LLM), plus opsi **multi-query**.
3. Halaman **Uji Pencarian** membandingkan ketiga mode berdampingan.
4. Kualitas retrieval diukur dengan **Hit@5** dan **MRR** pada 18 pertanyaan uji (`evals/dataset.yaml`), lalu dibandingkan antara `BAAI/bge-m3` di Hugging Face cloud dan `bge-m3-mlx-fp16` lokal di oMLX.

| Langkah | Waktu |
|---|---|
| 1. Fungsi `embed()` | 10 menit |
| 2. Tahap embed di worker | 15 menit |
| 3. Vector search dengan pgvector | 15 menit |
| 4. Keyword search + hybrid (RRF) | 20 menit |
| 5. Reranking dan multi-query | 15 menit |
| 6. Ukur Hit@5 / MRR | 15 menit |
| 7. Ganti model embedding + re-index | 15 menit |

Yang sudah disediakan: kolom `chunks.embedding vector(1024)` dengan index **HNSW** (`vector_cosine_ops`), kolom generated `content_tsv` dengan index **GIN**, endpoint `/api/search` dan `/api/search/compare`, halaman Uji Pencarian.

---

## Langkah 1 - `embed()` di `packages/shared/src/ai.ts`

```ts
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
        throw new Error(`Model ${config.EMBEDDING_MODEL} menghasilkan ${item.embedding.length} dimensi, ` +
          `sedangkan kolom chunks.embedding ${config.EMBEDDING_DIMENSIONS} dimensi.`);
      }
      out.push(item.embedding);
    }
  }
  return out;
}
```

> **Kenapa 1024?** Index HNSW butuh dimensi tetap. `text-embedding-3-small` (1536) bisa dipotong ke 1024 lewat parameter `dimensions` (Matryoshka), sementara `bge-m3` dan `multilingual-e5-large` memang 1024. Satu skema untuk semua provider.
>
> **Kenapa `encoding_format: "float"`?** Tanpa parameter ini SDK openai diam-diam meminta base64 lalu men-decode-nya. Provider yang mengabaikan permintaan itu dan mengirim array angka biasa membuat vektor rusak (1024 angka terbaca sebagai 256), sehingga pengecekan dimensi gagal.

## Langkah 2 - Tahap EMBED (`apps/worker/src/stages/embed.ts`)

```ts
const rows = await db.select({ id: chunks.id, content: chunks.content }).from(chunks).where(inArray(chunks.id, ctx.chunkIds));
const vectors = await embed(rows.map((r) => r.content));
for (let i = 0; i < rows.length; i++) {
  await db.update(chunks)
    .set({ embedding: vectors[i]!, embeddingModel: config.EMBEDDING_MODEL })
    .where(eq(chunks.id, rows[i]!.id));
}
return { message: `${rows.length} chunk di-embed dengan ${config.EMBEDDING_MODEL}`,
         detail: { model: config.EMBEDDING_MODEL, dimensions: vectors[0]?.length, chunks: rows.length } };
```

Restart worker, lalu proses ulang semua dokumen (tombol **Proses ulang**, atau `bun run reindex -- --all`).

✅ **Checkpoint 1**: tahap `embed` hijau; di **Lihat chunk** tertulis `BAAI/bge-m3`.

```sql
-- docker compose exec postgres psql -U rag
select embedding_model, count(*), vector_dims(embedding) from chunks group by 1,3;
```

## Langkah 3 - Vector search (`apps/api/src/rag/retriever.ts`)

```ts
export async function vectorSearch(query: string, limit: number, opts: RetrieveOptions = {}) {
  const vec = `[${(await embedOne(query)).join(",")}]`;
  const { rows } = await db.execute<Row>(sql`
    SELECT c.id, c.document_id, d.title, c.content, c.metadata,
           1 - (c.embedding <=> ${vec}::vector) AS score
    FROM chunks c JOIN documents d ON d.id = c.document_id
    WHERE ${filters(opts)}
      AND c.embedding IS NOT NULL
      AND c.embedding_model = ${config.EMBEDDING_MODEL}
    ORDER BY c.embedding <=> ${vec}::vector
    LIMIT ${limit}`);
  return rows.map((r) => toRetrieved(r, { vector: Number(r.score) }));
}
```

Poin penting:

- `<=>` = cosine distance (0 = identik); skor = `1 - distance`. `ORDER BY` memakai operator yang sama supaya index HNSW terpakai (cek dengan `EXPLAIN`).
- Filter `embedding_model` mencegah membandingkan vektor dari model berbeda.
- `filters(opts)` saat ini hanya `status = 'ready'` dan kategori; filter role ditambahkan di Lab 4.

## Langkah 4 - Keyword search + hybrid dengan Reciprocal Rank Fusion

Vector search lemah untuk istilah persis (nomor SOP, "BI-FAST", "LTKT", angka). Full-text search PostgreSQL melengkapinya:

```ts
export async function keywordSearch(query: string, limit: number, opts: RetrieveOptions = {}) {
  const terms = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1 && !STOPWORDS.has(t));
  if (terms.length === 0) return [];
  const tsquery = terms.join(" | ");                              // OR antar kata
  const { rows } = await db.execute<Row>(sql`
    SELECT c.id, c.document_id, d.title, c.content, c.metadata,
           ts_rank_cd(c.content_tsv, to_tsquery('simple', ${tsquery})) AS score
    FROM chunks c JOIN documents d ON d.id = c.document_id
    WHERE ${filters(opts)} AND c.content_tsv @@ to_tsquery('simple', ${tsquery})
    ORDER BY score DESC LIMIT ${limit}`);
  return rows.map((r) => toRetrieved(r, { keyword: Number(r.score) }));
}
```

Skor vector (0..1) dan `ts_rank` (tak berbatas) tidak bisa dijumlahkan langsung. **RRF** hanya memakai peringkat:

```ts
export function rrf(lists: RetrievedChunk[][], k = 60): RetrievedChunk[] {
  const merged = new Map<string, RetrievedChunk>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const add = 1 / (k + rank + 1);
      const prev = merged.get(item.id);
      if (prev) prev.scores = { ...prev.scores, ...item.scores, rrf: (prev.scores.rrf ?? 0) + add };
      else merged.set(item.id, { ...item, scores: { ...item.scores, rrf: add } });
    });
  }
  return [...merged.values()].map((c) => ({ ...c, score: c.scores.rrf! })).sort((a, b) => b.score - a.score);
}
```

> Konfigurasi `'simple'` dipakai karena PostgreSQL tidak punya stemmer Bahasa Indonesia bawaan. Diskusi: apa dampaknya untuk kata "pembukaan" vs "buka"?

## Langkah 5 - Reranking dan multi-query

- **`rerank()`**: kirim 15 kandidat teratas hasil RRF ke LLM dengan `chatJson()` dan skema `{ scores: [{ i, score }] }` (0-10), ambil `k` teratas. Alternatif produksi: cross-encoder seperti `bge-reranker-v2-m3`.
- **`expandQuery()`**: LLM menulis 3 variasi pertanyaan dengan istilah formal; tiap variasi dicari lalu digabung RRF (aktif dengan `multiQuery: true`).
- **`retrieve()`**: titik masuk yang dipakai `/api/search` dan chatbot Lab 4.

```ts
export async function retrieve(query: string, opts: RetrieveOptions = {}) {
  const mode = opts.mode ?? "hybrid";
  const k = opts.k ?? 5;
  const queries = opts.multiQuery ? await expandQuery(query) : [query];
  if (mode === "vector") {
    const lists = await Promise.all(queries.map((q) => vectorSearch(q, k, opts)));
    return lists.length === 1 ? lists[0]! : rrf(lists).slice(0, k);
  }
  const lists = (await Promise.all(queries.map(async (q) => [await vectorSearch(q, 20, opts), await keywordSearch(q, 20, opts)]))).flat();
  const fused = rrf(lists);
  return mode === "hybrid" ? fused.slice(0, k) : rerank(query, fused.slice(0, 15), k);
}
```

Kode lengkap `rerank()` dan `expandQuery()` ada di `day3-solution`.

✅ **Checkpoint 2**: di menu **Uji Pencarian**, cari "Berapa setoran awal minimum untuk membuka Tabungan Nusantara?". Ketiga kolom menampilkan chunk `4. Setoran Awal dan Biaya` dari SOP-001 di urutan atas. Coba juga "limit BI-FAST" (dokumen hasil scan) dan "jam buka teller" (gambar PNG).

## Langkah 6 - Ukur kualitas retrieval

`evals/dataset.yaml` berisi 18 pertanyaan dengan dokumen sumber (`doc`) dan potongan teks yang harus ditemukan (`must_contain`). Dataset yang sama dipakai lagi di Lab 5.

```bash
bun run retrieval:eval -- --save
```

Isi tabel (contoh format):

| Mode | Hit@5 | MRR | Latensi rata-rata |
|---|---|---|---|
| vector | | | |
| hybrid | | | |
| hybrid_rerank | | | |

Pertanyaan diskusi: pertanyaan mana yang gagal di `vector` tetapi berhasil di `hybrid`? Berapa biaya dan latensi tambahan reranking?

## Langkah 7 - Pindah embedding ke lokal (oMLX) + re-index

Sejauh ini embedding dihitung di Hugging Face cloud (`BAAI/bge-m3`), artinya teks dokumen dikirim ke pihak ketiga. Pindahkan ke model yang sama yang berjalan di laptop lewat oMLX (pastikan `bge-m3-mlx-fp16` sudah ter-load: `curl http://localhost:8000/v1/models`).

Ubah **hanya** bagian embedding di `.env`:

```bash
EMBEDDING_BASE_URL=http://localhost:8000/v1
EMBEDDING_API_KEY=omlx       # atau API key oMLX bila diaktifkan
EMBEDDING_MODEL=bge-m3-mlx-fp16
EMBEDDING_BATCH_SIZE=64
```

Jalankan `bun run model:check` dulu; harus muncul `dimensi=1024`.

Restart API dan worker. Coba cari sesuatu: hasilnya **kosong**, padahal modelnya sama (bge-m3). Penyebabnya: semua chunk masih ber-`embedding_model` `BAAI/bge-m3`, dan aplikasi tidak pernah mencampur vektor dari nama model berbeda. Index ulang:

```bash
bun run reindex
bun run retrieval:eval -- --save
```

Bandingkan Hit@5 / MRR cloud vs lokal di menu **Evaluasi** (bagian *retrieval*). Angkanya seharusnya hampir sama (bobot fp16 yang sama); yang berbeda adalah latensi dan ke mana data dokumen dikirim. Kembalikan `.env` ke HF cloud di akhir lab, lalu `bun run reindex` lagi.

> Diskusi: kalau kualitasnya setara, kapan bank tetap memilih embedding cloud? (skala, GPU, operasional) Kapan wajib lokal/on-prem?

✅ **Checkpoint 3**: Anda bisa menunjukkan angka Hit@5 dan MRR untuk embedding cloud vs lokal dan tiga mode retrieval.

---

## Kriteria selesai Lab 3

- [ ] `embed()` dan tahap embed berjalan; `embedding_model` tercatat per chunk
- [ ] `/api/search` mode vector, hybrid, hybrid_rerank (+ multi-query)
- [ ] Halaman Uji Pencarian membandingkan tiga mode
- [ ] Hit@5 / MRR tercatat untuk minimal dua konfigurasi

## Tantangan tambahan

1. Coba LangChain.js `PGVectorStore` dengan `OpenAIEmbeddings({ configuration: { baseURL } })` untuk query yang sama, lalu bandingkan kode dan hasilnya dengan query SQL buatan sendiri.
2. Tambahkan filter `category` di halaman Uji Pencarian.
3. Ubah `hnsw.ef_search` (`SET hnsw.ef_search = 100`) dan amati recall vs latensi.
