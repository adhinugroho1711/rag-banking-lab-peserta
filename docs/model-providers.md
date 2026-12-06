# Lapisan Model AI OpenAI-Compatible

Aplikasi memakai **satu client openai SDK** dengan `baseURL`. Chat (LLM) dan embedding dikonfigurasi terpisah di `.env`, sehingga misalnya LLM bisa di OpenAI sementara embedding di laptop.

```
LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS
```

## Contoh konfigurasi

| Provider | LLM_BASE_URL | LLM_MODEL (contoh) | Catatan |
|---|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4.1-mini` | Provider utama training |
| Ollama (laptop) | `http://localhost:11434/v1` | `qwen2.5:7b-instruct`, `llama3.1:8b`, `hf.co/<repo>-GGUF:Q4_K_M` | API key diisi bebas, mis. `ollama` |
| LM Studio | `http://localhost:1234/v1` | nama model yang di-load | |
| vLLM (server GPU on-prem) | `http://<server>:8000/v1` | `Qwen/Qwen2.5-7B-Instruct` | Dibahas, tidak dipraktikkan |
| Hugging Face Inference Providers (cloud) | `https://router.huggingface.co/v1` | `Qwen/Qwen2.5-72B-Instruct` | API key = token HF; lihat bagian Hugging Face cloud |
| HF TGI / Inference Endpoints | `https://<endpoint>/v1` | `tgi` | |

Dari dalam container Docker (Hari 5) ganti `localhost` dengan `host.docker.internal` untuk Ollama/LM Studio di Mac.

## Embedding

| Model | EMBEDDING_BASE_URL | Dimensi | Catatan |
|---|---|---|---|
| `text-embedding-3-small` | OpenAI | 1536, dipotong ke 1024 lewat parameter `dimensions` | Default |
| `bge-m3` | Ollama `http://localhost:11434/v1` | 1024 | Multibahasa, bagus untuk Bahasa Indonesia |
| `BAAI/bge-m3` | HF cloud `https://router.huggingface.co/v1` | 1024 | Model sama dengan versi Ollama, dijalankan di cloud |
| `intfloat/multilingual-e5-large` | HF cloud / TEI | 1024 | Idealnya pakai prefiks `query: ` / `passage: `; aplikasi belum menambahkannya, jadi `bge-m3` direkomendasikan |

Kolom `chunks.embedding` berdimensi tetap **1024** agar index HNSW bisa dipakai. Setiap chunk menyimpan `embedding_model`; pencarian hanya memakai chunk dengan model yang sama dengan `EMBEDDING_MODEL` aktif. **Setelah mengganti model embedding, jalankan `bun run reindex`.**

## Hugging Face cloud (tanpa server sendiri)

Status per 6 Desember 2026, dari dokumentasi resmi HF. **Selalu jalankan `bun run model:check` dengan token Anda sebelum kelas**, karena katalog model dan routing HF sering berubah.

### Konfigurasi yang direkomendasikan

```
LLM_BASE_URL=https://router.huggingface.co/v1
LLM_API_KEY=hf_xxx
LLM_MODEL=Qwen/Qwen2.5-72B-Instruct
EMBEDDING_BASE_URL=https://router.huggingface.co/v1
EMBEDDING_API_KEY=hf_xxx
EMBEDDING_MODEL=BAAI/bge-m3
EMBEDDING_BATCH_SIZE=32
```

- **Token**: buat di huggingface.co/settings/tokens, tipe *fine-grained*, centang **Make calls to Inference Providers**.
- **Chat**: `router.huggingface.co/v1` OpenAI-compatible (Chat Completions). Sejak 16 November 2026 HF meneruskan permintaan model bahasa lewat OpenRouter; token HF dan base URL tetap sama. Pilih provider dengan sufiks model: `:fastest`, `:cheapest`, atau nama provider (mis. `Qwen/Qwen2.5-72B-Instruct:together`). Daftar model yang tersedia: `curl https://router.huggingface.co/v1/models`.
- **Embedding**: dokumentasi HF terbaru menyebut embedding juga punya endpoint OpenAI-compatible lewat router, dan `BAAI/bge-m3` serta `intfloat/multilingual-e5-large` (keduanya 1024 dimensi) tersedia di katalog embedding OpenRouter (~US$0,01 per 1 juta token). Sebelum migrasi November 2026, `/v1/embeddings` di router mengembalikan 404 dan embedding hanya lewat `https://router.huggingface.co/hf-inference/models/<model>/pipeline/feature-extraction` (format non-OpenAI). Jika `model:check` masih 404, pakai Inference Endpoints di bawah.
- **Dimensi**: `bge-m3` = 1024, cocok langsung dengan kolom `chunks.embedding`. Jangan pakai model 384/768/4096 dimensi; `embed()` dan `model:check` akan menolaknya. Nama model `BAAI/bge-m3` berbeda dengan `bge-m3` di Ollama, jadi setelah pindah jalankan `bun run reindex`.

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
- Embedding semua sample-docs hanya ribuan token, jadi biayanya sen. Biaya terbesar ada di chat model besar (72B) dan evaluasi Lab 5 (LLM-as-judge).

### Privasi data

HF cloud **tetap pengiriman data ke pihak ketiga** (Hugging Face dan provider yang dipilih router, sebagian di luar Indonesia). Ini bukan pengganti on-premise: untuk dokumen nasabah atau data sensitif bank, gunakan model yang berjalan di infrastruktur bank (vLLM, TGI/TEI on-prem, atau Ollama di laptop untuk latihan). Di lab, HF cloud hanya untuk dokumen sintetis.

## Hal yang berbeda antar model

- **Structured output**: `chatJson()` mencoba `response_format: json_schema`, lalu turun ke `json_object`, lalu selalu validasi ulang dengan Zod. Model kecil lebih sering gagal validasi.
- **Tool calling**: tidak semua model lokal mendukung; uji dengan mode `tool` di LLM Playground.
- **Lisensi**: cek lisensi model di halaman Hugging Face sebelum dipakai (mis. Apache-2.0 untuk Qwen2.5-7B, Llama Community License untuk Llama).
- **Moderation API** hanya tersedia di OpenAI; guardrail lain tetap berjalan untuk semua provider.
