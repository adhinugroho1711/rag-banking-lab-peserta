# Lapisan Model AI OpenAI-Compatible

Aplikasi memakai **satu client openai SDK** dengan `baseURL`. Chat (LLM) dan embedding dikonfigurasi terpisah di `.env`, sehingga misalnya LLM bisa di Hugging Face cloud sementara embedding di laptop.

**Model yang dipakai di training:**

| | Cloud (default `.env`) | Lokal (Mac) |
|---|---|---|
| Server | Hugging Face Inference Providers `https://router.huggingface.co/v1` | oMLX `http://localhost:8000/v1` |
| LLM | `Qwen/Qwen4-35B-A3B` | `Qwen3-8B-4bit` |
| Embedding (1024 dimensi) | `BAAI/bge-m3` | `bge-m3-mlx-fp16` |

Jalur chat data nasabah (Lab 4) selalu memakai model lokal oMLX (`CUSTOMER_LLM_*`). OpenAI tidak dipakai di lab, tetapi tetap bisa dipasang karena API-nya sama.

```
LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS
```

## Contoh konfigurasi

| Provider | LLM_BASE_URL | LLM_MODEL (contoh) | Catatan |
|---|---|---|---|
| Hugging Face Inference Providers (cloud) | `https://router.huggingface.co/v1` | `Qwen/Qwen4-35B-A3B` | **Cloud training.** API key = token HF; lihat bagian Hugging Face cloud |
| oMLX (laptop Mac, MLX) | `http://localhost:8000/v1` | `Qwen3-8B-4bit` | **Lokal training.** API key bebas kecuali API key diaktifkan di Settings oMLX |
| Ollama (laptop) | `http://localhost:11434/v1` | `qwen3:8b`, `hf.co/<repo>-GGUF:Q4_K_M` | Alternatif lokal; API key bebas, mis. `ollama` |
| LM Studio | `http://localhost:1234/v1` | nama model yang di-load | |
| vLLM (server GPU on-prem) | `http://<server>:8000/v1` | `Qwen/Qwen2.5-7B-Instruct` | Dibahas, tidak dipraktikkan |
| HF TGI / Inference Endpoints | `https://<endpoint>/v1` | `tgi` | |
| OpenAI | `https://api.openai.com/v1` | `gpt-4.1-mini` | Tidak dipakai di lab; contoh provider komersial |

Dari dalam container Docker (Hari 5) ganti `localhost` dengan `host.docker.internal` untuk oMLX/Ollama/LM Studio di Mac, mis. `http://host.docker.internal:8000/v1`.

## Embedding

| Model | EMBEDDING_BASE_URL | Dimensi | Catatan |
|---|---|---|---|
| `BAAI/bge-m3` | HF cloud `https://router.huggingface.co/v1` | 1024 | **Default training.** Multibahasa, bagus untuk Bahasa Indonesia |
| `bge-m3-mlx-fp16` | oMLX `http://localhost:8000/v1` | 1024 | Model yang sama (bobot MLX fp16), jalan di laptop |
| `bge-m3` | Ollama `http://localhost:11434/v1` | 1024 | Alternatif lokal |
| `text-embedding-3-small` | OpenAI | 1536, dipotong ke 1024 lewat parameter `dimensions` | Tidak dipakai di lab |
| `intfloat/multilingual-e5-large` | HF cloud / TEI | 1024 | Idealnya pakai prefiks `query: ` / `passage: `; aplikasi belum menambahkannya, jadi `bge-m3` direkomendasikan |

Kolom `chunks.embedding` berdimensi tetap **1024** agar index HNSW bisa dipakai. Setiap chunk menyimpan `embedding_model`; pencarian hanya memakai chunk dengan model yang sama dengan `EMBEDDING_MODEL` aktif. **Setelah mengganti model embedding, jalankan `bun run reindex`.** Ini berlaku juga antara `BAAI/bge-m3` (HF) dan `bge-m3-mlx-fp16` (oMLX): modelnya sama, tetapi namanya berbeda sehingga chunk lama tidak ikut dicari.

## oMLX (lokal, Mac Apple Silicon)

oMLX menjalankan model MLX dan menyediakan API OpenAI-compatible di port 8000 (chat + embeddings).

```
LLM_BASE_URL=http://localhost:8000/v1
LLM_API_KEY=omlx            # isi API key oMLX bila diaktifkan di Settings
LLM_MODEL=Qwen3-8B-4bit
EMBEDDING_BASE_URL=http://localhost:8000/v1
EMBEDDING_API_KEY=omlx
EMBEDDING_MODEL=bge-m3-mlx-fp16
```

- Nama model harus persis sama dengan ID di `curl http://localhost:8000/v1/models`.
- Pastikan model embedding ikut ter-load; bila tidak, tahap `embed` gagal "Connection error" atau 404.
- Dari Docker: `http://host.docker.internal:8000/v1`. Biarkan oMLX mendengarkan di 127.0.0.1 (Docker Desktop meneruskan `host.docker.internal` ke sana).
- Di Mac 16 GB, Qwen3-8B-4bit (~4,5 GB) + bge-m3 (~1,1 GB) cukup, tetapi matikan profile `day5` (Neo4j + Langfuse) bila RAM penuh.

## Hugging Face cloud (tanpa server sendiri)

Status per 6 Desember 2026, dari dokumentasi resmi HF. **Selalu jalankan `bun run model:check` dengan token Anda sebelum kelas**, karena katalog model dan routing HF sering berubah.

### Konfigurasi yang direkomendasikan

```
LLM_BASE_URL=https://router.huggingface.co/v1
LLM_API_KEY=hf_xxx
LLM_MODEL=Qwen/Qwen4-35B-A3B
EMBEDDING_BASE_URL=https://router.huggingface.co/v1
EMBEDDING_API_KEY=hf_xxx
EMBEDDING_MODEL=BAAI/bge-m3
EMBEDDING_BATCH_SIZE=32
```

- **Token**: buat di huggingface.co/settings/tokens, tipe *fine-grained*, centang **Make calls to Inference Providers**.
- **Chat**: `router.huggingface.co/v1` OpenAI-compatible (Chat Completions). Sejak 16 November 2026 HF meneruskan permintaan model bahasa lewat OpenRouter; token HF dan base URL tetap sama. Pilih provider dengan sufiks model: `:fastest`, `:cheapest`, atau nama provider (mis. `Qwen/Qwen4-35B-A3B:fastest`). Daftar model yang tersedia: `curl https://router.huggingface.co/v1/models`.
- **Embedding**: dokumentasi HF terbaru menyebut embedding juga punya endpoint OpenAI-compatible lewat router, dan `BAAI/bge-m3` serta `intfloat/multilingual-e5-large` (keduanya 1024 dimensi) tersedia di katalog embedding OpenRouter (~US$0,01 per 1 juta token). Sebelum migrasi November 2026, `/v1/embeddings` di router mengembalikan 404 dan embedding hanya lewat `https://router.huggingface.co/hf-inference/models/<model>/pipeline/feature-extraction` (format non-OpenAI). Jika `model:check` masih 404, pakai Inference Endpoints di bawah.
- **Dimensi**: `bge-m3` = 1024, cocok langsung dengan kolom `chunks.embedding`. Jangan pakai model 384/768/4096 dimensi; `embed()` dan `model:check` akan menolaknya. Nama model `BAAI/bge-m3` berbeda dengan `bge-m3-mlx-fp16` di oMLX, jadi setelah pindah jalankan `bun run reindex`.

### Alternatif: Inference Endpoints (dedicated)

Deploy `BAAI/bge-m3` di ui.endpoints.huggingface.co (engine TEI). TEI menyediakan `/v1/embeddings` OpenAI-compatible:

```
EMBEDDING_BASE_URL=https://<nama-endpoint>.endpoints.huggingface.cloud/v1
EMBEDDING_API_KEY=hf_xxx
EMBEDDING_MODEL=BAAI/bge-m3
```

Ditagih per jam selama endpoint menyala (bukan per token); aktifkan *scale to zero* dan matikan setelah kelas. Satu endpoint bisa dipakai bersama satu kelas.

### Biaya dan batas untuk satu kelas

- Akun HF **gratis tidak mendapat kredit bulanan** Inference Providers; harus beli kredit atau PRO. **PRO = US$2 kredit/bulan**, Team/Enterprise US$2 per seat (kredit organisasi dibagi bersama). Setelah kredit habis, ditagih *pay-as-you-go* dengan harga provider tanpa markup HF.
- Untuk kelas, paling mudah: satu organisasi HF (Team) atau satu token instruktur dengan kredit terisi, dibagikan sementara lalu dicabut setelah kelas. Hati-hati 20+ peserta memakai satu token: rate limit provider (HTTP 429) lebih cepat tercapai. Client sudah retry otomatis 5x dengan backoff; turunkan `EMBEDDING_BATCH_SIZE` bila masih 429/413.
- Embedding semua sample-docs hanya ribuan token, jadi biayanya sen. Biaya terbesar ada di chat Qwen4-35B-A3B dan evaluasi Lab 5 (Qwen4 sebagai LLM-as-judge).

### Privasi data

HF cloud **tetap pengiriman data ke pihak ketiga** (Hugging Face dan provider yang dipilih router, sebagian di luar Indonesia). Ini bukan pengganti on-premise: untuk dokumen nasabah atau data sensitif bank, gunakan model yang berjalan di infrastruktur bank (vLLM, TGI/TEI on-prem, atau oMLX di laptop untuk latihan). Di lab, HF cloud hanya untuk dokumen sintetis.

## Hal yang berbeda antar model

- **Structured output**: `chatJson()` mencoba `response_format: json_schema`, lalu turun ke `json_object`, lalu selalu validasi ulang dengan Zod. Model kecil lebih sering gagal validasi.
- **Tool calling**: tidak semua model lokal mendukung; uji dengan mode `tool` di LLM Playground.
- **Lisensi**: cek lisensi model di halaman Hugging Face sebelum dipakai (Qwen3-8B dan Qwen4-35B-A3B: Apache-2.0; Llama: Llama Community License).
- **Blok `<think>`**: Qwen3 (dan Qwen4 dalam mode berpikir) bisa menulis penalaran di `<think>...</think>` sebelum jawaban. Jalur data nasabah sudah membuangnya; evaluasi promptfoo Lab 5 juga membuangnya lewat `transform`. Untuk menonaktifkan mode berpikir Qwen3 per permintaan, tambahkan `/no_think` di pesan.
- **Moderation API** hanya tersedia di OpenAI; karena lab tidak memakai OpenAI, guardrail lain (pola injection, filter role, validasi output) yang berjalan.
