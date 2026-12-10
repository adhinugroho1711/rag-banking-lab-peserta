# RAG Banking Lab

Starter project dan lab bertahap untuk training **Building RAG Applications for Banking** (5 hari).
Selama training peserta membangun satu sistem RAG utuh dalam TypeScript:

- **Pipeline system + dashboard admin**: upload dokumen, user management, progres ingestion per tahap
- **Backend RAG**: embedding, pgvector, hybrid search, reranking, agent LangGraph.js dengan guardrails
- **Chatbot**: jawaban streaming dengan sitasi, filter dokumen per role, audit log

Semua dokumen di `sample-docs/` adalah **dokumen sintetis** milik bank fiktif "Bank Nusantara". Jangan mengunggah dokumen atau data nasabah sebenarnya.

## Arsitektur

```
apps/web     React + Vite   dashboard admin + chatbot            :5173 (dev) / :8080 (produksi)
apps/api     Bun + Express 5 + Drizzle   auth, dokumen, search, chat (SSE)   :3000  (Swagger /docs)
apps/worker  Bun + pg-boss   pipeline: parse -> clean -> pii -> chunk -> embed -> graph
packages/shared   skema Drizzle, config .env, client AI OpenAI-compatible (ai.ts), antrean pg-boss
```

| Service (docker compose) | Port | Dipakai mulai |
|---|---|---|
| PostgreSQL 17 + pgvector | 5432 | Hari 1 |
| Presidio analyzer / anonymizer | 5002 / 5001 | Hari 2 |
| Docling (opsional, profile `docling`) | 5003 | Hari 2 |
| Neo4j (profile `day5`) | 7474 / 7687 | Hari 5 |
| Langfuse (profile `day5`) | 3001 | Hari 5 |
| oMLX, server model lokal (jalan native di Mac) | 8000 | Hari 1 |

## Branch

| Branch | Isi |
|---|---|
| `main` | Starter: semua kode non-RAG sudah jadi, bagian lab berisi `TODO Lab N` |
| `day1-solution` | Selesai Lab 1: role-based access, client model OpenAI-compatible, endpoint LLM |
| `day2-solution` | + pipeline ingestion: parse/OCR, cleaning, PII (Presidio), chunking |
| `day3-solution` | + embedding, pgvector, hybrid search, reranking, multi-query |
| `day4-solution` | + agent LangGraph, guardrails, filter role, audit log, chat streaming |
| `day5-solution` | + GraphRAG, Langfuse tracing, rate limiting, evaluasi & red teaming |

Branch `dayN-solution` baru muncul di repo ini **setelah Lab N selesai** (dirilis instruktur di akhir setiap hari). Kerjakan lab dari hasil kerja sendiri; branch solusi dipakai untuk mengejar ketertinggalan keesokan harinya:

```bash
git fetch origin && git checkout -b lab3 origin/day2-solution
```

## Persiapan laptop (sebelum Hari 1)

- Docker Desktop atau Podman, **Bun** (`curl -fsSL https://bun.sh/install | bash`), Node.js 20+ (untuk `npx promptfoo`)
- oMLX (server model lokal OpenAI-compatible untuk Apple Silicon, port 8000). Unduh model sebelum kelas (butuh internet cepat):
  - `Qwen3-8B-4bit`: LLM lokal (~4,5 GB)
  - `bge-m3-mlx-fp16`: embedding multibahasa 1024 dimensi (~1,1 GB)

  Cek: `curl http://localhost:8000/v1/models` harus menampilkan kedua ID model tersebut.
- Token Hugging Face (*fine-grained*, izin **Make calls to Inference Providers**) dari penyelenggara untuk model cloud `Qwen/Qwen4-35B-A3B` dan `BAAI/bge-m3` (jangan di-commit)

## Menjalankan

```bash
cp .env.example .env            # isi LLM_API_KEY, EMBEDDING_API_KEY, HF_TOKEN (token HF)
bun run model:check             # cek koneksi model cloud/lokal
bun install
docker compose up -d            # postgres + presidio
bun run db:migrate
bun run db:seed                 # admin@bank.local, editor@bank.local, user@bank.local (Rahasia123!)

bun run dev:api                 # terminal 1 -> http://localhost:3000/docs
bun run dev:worker              # terminal 2
bun run dev:web                 # terminal 3 -> http://localhost:5173
```

Hari 5 (semua service dalam container): `docker compose --profile day5 --profile app up -d --build` lalu buka http://localhost:8080.

## Mengganti model (tanpa mengubah kode)

Semua pemanggilan model lewat `packages/shared/src/ai.ts` (openai SDK + `baseURL`). Lihat [docs/model-providers.md](docs/model-providers.md).

## Skrip

| Perintah | Kegunaan |
|---|---|
| `bun run chunk:compare <file> [ukuran] [overlap]` | Bandingkan strategi chunking (Lab 2) |
| `bun run retrieval:eval [-- --save]` | Hit@5 dan MRR untuk vector / hybrid / rerank (Lab 3) |
| `bun run reindex [-- --all]` | Index ulang setelah `EMBEDDING_MODEL` diganti (Lab 3) |
| `bun run --silent token <email>` | Cetak JWT untuk promptfoo (Lab 5) |
| `bun run eval:import <file.json> <quality\|redteam>` | Impor hasil promptfoo ke dashboard (Lab 5) |

## Panduan lab

[Lab 1](docs/labs/lab-1.md) · [Lab 2](docs/labs/lab-2.md) · [Lab 3](docs/labs/lab-3.md) · [Lab 4](docs/labs/lab-4.md) · [Lab 5](docs/labs/lab-5.md) · [Troubleshooting](docs/troubleshooting.md)
