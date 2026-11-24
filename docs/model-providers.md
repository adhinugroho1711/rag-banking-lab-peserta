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
| Hugging Face Inference Providers | `https://router.huggingface.co/v1` | `Qwen/Qwen2.5-72B-Instruct` | API key = token HF |
| HF TGI / Inference Endpoints | `https://<endpoint>/v1` | `tgi` | |

Dari dalam container Docker (Hari 5) ganti `localhost` dengan `host.docker.internal` untuk Ollama/LM Studio di Mac.

## Embedding

| Model | EMBEDDING_BASE_URL | Dimensi | Catatan |
|---|---|---|---|
| `text-embedding-3-small` | OpenAI | 1536, dipotong ke 1024 lewat parameter `dimensions` | Default |
| `bge-m3` | Ollama `http://localhost:11434/v1` | 1024 | Multibahasa, bagus untuk Bahasa Indonesia |
| `multilingual-e5-large` | HF TEI / Inference Providers | 1024 | Tambahkan prefiks `query: ` / `passage: ` untuk hasil terbaik |

Kolom `chunks.embedding` berdimensi tetap **1024** agar index HNSW bisa dipakai. Setiap chunk menyimpan `embedding_model`; pencarian hanya memakai chunk dengan model yang sama dengan `EMBEDDING_MODEL` aktif. **Setelah mengganti model embedding, jalankan `bun run reindex`.**

## Hal yang berbeda antar model

- **Structured output**: `chatJson()` mencoba `response_format: json_schema`, lalu turun ke `json_object`, lalu selalu validasi ulang dengan Zod. Model kecil lebih sering gagal validasi.
- **Tool calling**: tidak semua model lokal mendukung; uji dengan mode `tool` di LLM Playground.
- **Lisensi**: cek lisensi model di halaman Hugging Face sebelum dipakai (mis. Apache-2.0 untuk Qwen2.5-7B, Llama Community License untuk Llama).
- **Moderation API** hanya tersedia di OpenAI; guardrail lain tetap berjalan untuk semua provider.
