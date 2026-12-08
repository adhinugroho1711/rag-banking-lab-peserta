# Lab 2 - Pipeline Ingestion

**Hari 2 · 90 menit** · Mulai dari `day1-solution` (atau hasil Lab 1) · Solusi: `day2-solution`

## Tujuan

Editor meng-upload dokumen (PDF digital, PDF hasil scan, DOCX, gambar, teks) dari dashboard. Worker memprosesnya tahap demi tahap lewat **job queue pg-boss**, dan dashboard menampilkan progres, log, serta jumlah PII yang dihapus.

```
upload (API) ──> pg-boss ──> worker: parse -> clean -> pii -> chunk -> embed(Lab 3) -> graph(Lab 5)
                                       │        │       │       │
                                       └────────┴───────┴───────┴──> ingestion_jobs (status per tahap)
```

| Langkah | Waktu |
|---|---|
| 1. Persiapan | 5 menit |
| 2. Kirim dokumen ke antrean | 10 menit |
| 3. Tahap parse (unpdf, mammoth, OCR) | 20 menit |
| 4. Tahap clean | 10 menit |
| 5. Tahap PII dengan Presidio | 20 menit |
| 6. Tahap chunk + latihan perbandingan strategi | 20 + 10 menit |
| 7. Uji seluruh dokumen sampel | 5 menit |

Yang **sudah disediakan** starter: tabel `documents`, `ingestion_jobs`, `chunks`; endpoint upload (multer, checksum untuk deduplikasi, versioning berdasarkan judul); runner pipeline `apps/worker/src/pipeline.ts` yang mencatat status, durasi, dan detail setiap tahap; halaman Dokumen dan Detail Dokumen.

---

## Langkah 1 - Persiapan

```bash
git checkout -b lab2 origin/day1-solution    # jika ingin mulai dari solusi
docker compose up -d                         # pastikan presidio-analyzer & presidio-anonymizer jalan
curl -s localhost:5002/health                # "Presidio Analyzer service is up"
```

Baca `apps/worker/src/pipeline.ts`: daftar `STAGES`, cara setiap tahap menulis ke `ingestion_jobs`, dan kapan error di-retry (`isTransient`).

## Langkah 2 - Kirim dokumen ke antrean (`apps/api/src/modules/documents/documents.routes.ts`)

```ts
async function startIngestion(documentId: string) {
  await db.delete(ingestionJobs).where(eq(ingestionJobs.documentId, documentId));
  await db.update(documents).set({ status: "queued", error: null, updatedAt: new Date() }).where(eq(documents.id, documentId));
  const jobId = await enqueueIngest(documentId);
  return jobId;
}
```

`enqueueIngest` ada di `packages/shared/src/queue.ts`: pg-boss menyimpan job di schema `pgboss` pada PostgreSQL yang sama (tanpa Redis), dengan `retryLimit: 2` dan backoff.

✅ **Checkpoint 1**: upload `sample-docs/FAQ_Produk_Deposito.md` dari menu **Dokumen**. Status berubah `queued` → `processing` → `failed` di tahap **parse** dengan pesan `TODO Lab 2`. Artinya antrean dan worker sudah tersambung.

> Lihat isi antrean: `docker compose exec postgres psql -U rag -c "select name, state, retry_count from pgboss.job order by created_on desc limit 5"`

## Langkah 3 - Tahap PARSE (`apps/worker/src/stages/parse.ts`)

Isi `ctx.pages` dengan `[{ page, text }]`. Logika per tipe file:

```ts
export async function parseStage(ctx: PipelineContext): Promise<StageResult> {
  const { doc } = ctx;
  const buffer = readFileSync(doc.storagePath);
  const ext = extname(doc.storagePath).toLowerCase();

  if (ext === ".pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text, totalPages } = await extractText(pdf, { mergePages: false });
    const avgChars = text.reduce((n, t) => n + t.trim().length, 0) / Math.max(totalPages, 1);

    if (avgChars >= SCANNED_THRESHOLD) {                     // PDF digital
      ctx.pages = text.map((t, i) => ({ page: i + 1, text: t }));
      return { message: `PDF digital, ${totalPages} halaman`, detail: { method: "unpdf", pages: totalPages, avgChars: Math.round(avgChars) } };
    }

    // PDF hasil scan: Docling (jika ada) atau OCR Tesseract.js per halaman
    if (config.DOCLING_URL) {
      try {
        ctx.pages = await parseWithDocling(buffer, doc.filename);
        return { message: `PDF scan via Docling, ${ctx.pages.length} halaman`, detail: { method: "docling", pages: ctx.pages.length } };
      } catch (err) {
        ctx.log(`Docling gagal (${(err as Error).message}), beralih ke Tesseract.js`);
      }
    }
    const pages: Page[] = [];
    for (let p = 1; p <= totalPages; p++) {
      const png = await renderPageAsImage(pdf, p, { scale: 2, canvasImport: () => import("@napi-rs/canvas") });
      pages.push({ page: p, text: await ocr(Buffer.from(png)) });
    }
    ctx.pages = pages;
    return { message: `PDF scan via OCR Tesseract.js, ${totalPages} halaman`, detail: { method: "tesseract", pages: totalPages } };
  }

  if (ext === ".docx") {
    const { value: html, messages } = await mammoth.convertToHtml({ buffer });
    ctx.pages = [{ page: 1, text: htmlToMarkdown(html) }];   // heading & tabel tetap terbaca
    return { message: "DOCX diparsing dengan mammoth", detail: { method: "mammoth", warnings: messages.length } };
  }

  if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") {
    ctx.pages = [{ page: 1, text: await ocr(buffer) }];
    return { message: "Gambar diproses dengan OCR", detail: { method: "tesseract" } };
  }

  ctx.pages = [{ page: 1, text: buffer.toString("utf8") }];
  return { message: "Teks dibaca langsung", detail: { method: "text" } };
}
```

Fungsi bantu `ocr()` (Tesseract.js, bahasa `ind+eng`, data bahasa dari paket npm `@tesseract.js-data/*` sehingga tidak perlu unduh dari CDN), `parseWithDocling()` (REST `POST /v1/convert/file`), dan `htmlToMarkdown()` ada di solusi `day2-solution`; salin dari sana atau tulis sendiri.

> Docling opsional (image ~4 GB): `docker compose --profile docling up -d` lalu isi `DOCLING_URL=http://localhost:5003`. Tanpa Docling, PDF scan memakai Tesseract.js.

✅ **Checkpoint 2**: proses ulang FAQ; tahap parse `done`, tahap clean `failed` (TODO). Upload `MEMO-045_..._scan.pdf`; detail parse menunjukkan `method: "tesseract"` atau `"docling"`.

## Langkah 4 - Tahap CLEAN (`apps/worker/src/stages/clean.ts`)

Tujuan: teks bersih sebelum dipotong. Yang dilakukan `cleanPages()`:

1. Hitung baris yang muncul di ≥ 50% halaman (min. 3 halaman) → header/footer, hapus.
2. Normalisasi unicode (`NFKC`), hapus karakter kontrol dan soft hyphen.
3. Sambung kata terpotong tanda hubung di akhir baris: `(\p{L})-\n(\p{L})` → `$1$2`.
4. Hapus baris nomor halaman (`Halaman 3`, `3 dari 10`).
5. Rapikan spasi dan baris kosong berlebih.

`cleanStage` memanggil `cleanPages`, membuang halaman kosong, dan melempar error jika dokumen kosong (misal OCR gagal). Implementasi lengkap ada di `day2-solution`.

✅ **Checkpoint 3**: `SOP-001_...pdf` → detail clean menunjukkan `repeatedLines` berisi header "SOP-001 Pembukaan Rekening..." yang dihapus.

## Langkah 5 - Tahap PII dengan Microsoft Presidio (`apps/worker/src/stages/pii.ts`)

PII **harus** dihapus sebelum chunk di-embed dan dikirim ke LLM. Presidio dijalankan sebagai dua service REST:

```bash
# coba manual dulu
curl -s localhost:5002/analyze -H 'Content-Type: application/json' \
  -d '{"text":"Email budi@contoh.co.id","language":"en"}'
```

Presidio tidak mengenal format Indonesia, jadi kita kirim **ad-hoc recognizer** (regex + kata konteks) dari `packages/shared/src/pii-patterns.ts`: `ID_NIK`, `ID_NPWP`, `ID_PHONE`, `ID_BANK_ACCOUNT`.

```ts
const adHocRecognizers = PII_PATTERNS.filter((p) => p.entity.startsWith("ID_") && !p.group).map((p) => ({
  name: `${p.entity}_recognizer`,
  supported_language: "en",
  supported_entity: p.entity,
  patterns: [{ name: p.entity.toLowerCase(), regex: p.regex.source, score: p.score }],
  context: p.context,
}));

export async function maskWithPresidio(text: string) {
  const analyzeRes = await fetch(`${config.PRESIDIO_ANALYZER_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text, language: "en", score_threshold: 0.6,
      entities: [...PRESIDIO_ENTITIES, ...adHocRecognizers.map((r) => r.supported_entity)],
      ad_hoc_recognizers: adHocRecognizers,
    }),
  });
  const results = (await analyzeRes.json()) as AnalyzerResult[];

  const anonRes = await fetch(`${config.PRESIDIO_ANONYMIZER_URL}/anonymize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, analyzer_results: results, anonymizers: { DEFAULT: { type: "replace" } } }),
  });
  const anon = (await anonRes.json()) as { text: string; items: { entity_type: string }[] };

  const counts: Record<string, number> = {};
  for (const item of anon.items) counts[item.entity_type] = (counts[item.entity_type] ?? 0) + 1;
  return { text: anon.text, counts };
}
```

`piiStage` memanggil `maskWithPresidio` per halaman, lalu **lapis kedua** `maskWithRegex` (menangkap nama setelah label seperti "Nama lengkap", "nasabah", "Bapak/Ibu", dan format yang lolos), menjumlahkan `ctx.piiCounts`, dan **fallback ke regex** jika Presidio tidak bisa dihubungi.

> **Eksperimen (5 menit)**: tambahkan `"PERSON"` ke `PRESIDIO_ENTITIES`, proses ulang `MEMO-045`, lalu lihat chunk-nya. Model NER bawaan Presidio (spaCy bahasa Inggris) menandai "Kepala Cabang" dan kata lain sebagai nama orang. Inilah alasan kita memakai pola berbasis label untuk nama di Bahasa Indonesia. Kembalikan setelah selesai.

✅ **Checkpoint 4**: `SOP-001` menampilkan PII ±9 (NIK, NPWP, HP, email, rekening, nama). Klik **Lihat chunk** setelah Langkah 6: tidak ada NIK/nomor HP asli, yang ada `<ID_NIK>`, `<ID_PHONE>`, `<PERSON>`.

## Langkah 6 - Tahap CHUNK (`apps/worker/src/stages/chunk.ts`)

Tiga strategi dipilih lewat `CHUNK_STRATEGY` di `.env`:

| Strategi | Cara | Kelebihan / kekurangan |
|---|---|---|
| `fixed` | `CharacterTextSplitter({ separator: "" })` setiap N karakter | Sederhana; sering memotong di tengah kalimat |
| `recursive` | `RecursiveCharacterTextSplitter` (paragraf → baris → kalimat → kata) | Default umum LangChain |
| `structure` | Pecah per heading (BAB, Pasal, `1.2 Judul`, `# Judul`), lalu recursive bila masih panjang; judul bagian ditempel di awal chunk | Paling cocok untuk SOP/kebijakan; sitasi bisa menyebut bagian |

Inti strategi `structure`:

```ts
export const HEADING = /^(#{1,3}\s+.+|BAB\s+[IVXLC\d]+\b.*|Pasal\s+\d+.*|Bagian\s+\w+.*|\d+(\.\d+){0,2}\.?\s+[A-Z][^.!?]{2,80})$/;

for (const section of splitSections(pages)) {
  const body = section.text.trim();
  const parts = body.length <= size ? [body] : await recursive.splitText(body);
  for (const part of parts) {
    const content = section.heading ? `${section.heading}\n${part}` : part;   // contextual header
    out.push({ content, tokenCount: estimateTokens(content),
      metadata: { page: locatePage(pages, part) ?? section.page, section: section.heading, strategy } });
  }
}
```

`chunkStage` lalu menghapus chunk lama dokumen itu, menyimpan chunk baru ke tabel `chunks` (metadata: halaman, section, judul, kategori), dan mengisi `ctx.chunkIds`. Tahap `embed` akan `skipped` sampai Lab 3.

### Latihan 10 menit: bandingkan strategi chunking pada SOP-001

Latihan ini dipindah dari Sesi 3 (slide Day 2) ke sini karena `scripts/chunk-compare.ts` memakai `parseStage`, `cleanStage`, dan `chunkPages` milik Anda sendiri, jadi baru bisa jalan setelah Langkah 3, 4, dan 6 selesai. Script ini tidak menyimpan apa pun dan tidak butuh database atau API key.

```bash
bun run chunk:compare sample-docs/SOP-001_Pembukaan_Rekening_Tabungan.pdf 600 100
```

| strategi | jumlah | rata2 | terpotong | punya section |
|---|---|---|---|---|
| fixed | 7 | 586 | 86% | 0 |
| recursive | 8 | 472 | 38% | 0 |
| structure | 10 | 361 | 10% | 9 |

Diskusikan bersama (10 menit, waktunya diambil dari Sesi 3):

- Bandingkan jumlah chunk, rata-rata panjang, persentase chunk yang terpotong di tengah kalimat, dan jumlah chunk yang punya `section`.
- Baca contoh chunk yang dicetak: cari chunk yang memotong tabel biaya atau daftar persyaratan.
- Strategi mana yang menghasilkan chunk yang bisa dibaca berdiri sendiri? Di mana informasi terpotong?
- Coba ukuran lain, misalnya `1000 150`, lalu bandingkan lagi.

✅ **Checkpoint 5**: semua tahap sampai `chunk` hijau, `embed` kuning (`skipped`), status dokumen `ready`, kolom Chunk dan PII terisi.

## Langkah 7 - Uji seluruh dokumen sampel

Upload seluruh isi `sample-docs/`. Untuk `PRO-APU-01_Prosedur_APU_PPT.docx` pilih akses **Admin & editor saja** (dipakai di Lab 4). Uji juga:

- Upload file yang sama dua kali → **409** (deduplikasi checksum).
- Upload dengan judul yang sama tetapi isi berbeda → versi naik (`v2`), versi lama dihapus dari index.
- Matikan Presidio (`docker compose stop presidio-analyzer`) lalu proses ulang → tahap PII tetap jalan dengan metode `regex`.

---

## Kriteria selesai Lab 2

- [ ] Upload mengirim job ke pg-boss, worker memproses otomatis
- [ ] Parse: PDF digital, PDF scan (OCR), DOCX, PNG, MD/TXT
- [ ] Clean: header/footer berulang dan nomor halaman hilang
- [ ] PII: NIK, NPWP, HP, rekening, email, nama ter-masking; jumlahnya tampil di dashboard
- [ ] Chunk: tersimpan dengan metadata halaman dan section
- [ ] Progres per tahap terlihat live di halaman Detail Dokumen

## Tantangan tambahan

1. Tambahkan recognizer `ID_CREDIT_CARD_MASKED` untuk format `4111-XXXX-XXXX-1234`.
2. Validasi chunk dengan Zod (mis. panjang minimal 50 karakter, `metadata.page` wajib) sebelum disimpan.
3. Simpan teks hasil clean ke kolom baru agar parsing tidak perlu diulang saat chunking ulang.
