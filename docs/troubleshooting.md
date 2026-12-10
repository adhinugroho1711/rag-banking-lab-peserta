# Troubleshooting

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `Konfigurasi .env tidak valid` | `.env` belum dibuat atau `JWT_SECRET` < 8 karakter | `cp .env.example .env` lalu lengkapi |
| `ECONNREFUSED 5432` | Postgres belum jalan | `docker compose up -d postgres` |
| `type "vector" does not exist` | Extension pgvector belum aktif | Pastikan image `pgvector/pgvector:pg17`; migrasi pertama menjalankan `CREATE EXTENSION vector` |
| Dokumen tetap `queued` | Worker tidak jalan atau `startIngestion` masih TODO | `bun run dev:worker`; selesaikan Lab 2 langkah 2 |
| Tahap gagal `TODO Lab N` | Bagian lab belum dikerjakan | Kerjakan langkah lab, atau checkout `dayN-solution` |
| `Presidio tidak bisa dihubungi` di log | Container presidio belum siap (startup ~30 detik) | Tunggu lalu klik **Proses ulang**; pipeline otomatis memakai fallback regex |
| OCR lambat | Tesseract berjalan di CPU | Normal 5-15 detik per halaman; aktifkan Docling (`docker compose --profile docling up -d`) |
| `menghasilkan 1536 dimensi` | Model embedding bukan 1024 dimensi | Pakai `BAAI/bge-m3` (HF) / `bge-m3-mlx-fp16` (oMLX) atau model 1024 lain |
| Search kosong setelah ganti model embedding | Chunk lama memakai model lain (termasuk `BAAI/bge-m3` ↔ `bge-m3-mlx-fp16`) | `bun run reindex` |
| `401`/`403` dari `router.huggingface.co` | Token HF tidak punya izin Inference Providers | Buat token *fine-grained* dengan izin **Make calls to Inference Providers** |
| `402` dari Hugging Face | Kredit Inference Providers habis / akun gratis | Isi kredit atau PRO; lihat `docs/model-providers.md` |
| `404` untuk embedding di Hugging Face | Model/endpoint embedding tidak tersedia di router | `bun run model:check`; pakai Inference Endpoints (TEI) atau oMLX lokal |
| `menghasilkan 256 dimensi` (seharusnya 1024) | Provider mengabaikan `encoding_format` base64 | Pastikan `embed()` mengirim `encoding_format: "float"` |
| `Connection error` ke oMLX | Server oMLX mati, model belum ter-load, atau `localhost` dipakai dari dalam Docker | `curl http://localhost:8000/v1/models`; di Docker pakai `host.docker.internal:8000` |
| `401` dari oMLX | API key diaktifkan di Settings oMLX | Isi `LLM_API_KEY`/`EMBEDDING_API_KEY`/`CUSTOMER_LLM_API_KEY` dengan key oMLX |
| Jawaban berisi `<think>...</think>` | Qwen3/Qwen4 dalam mode berpikir | Tambahkan `/no_think` di pertanyaan; evaluasi Lab 5 sudah membuangnya otomatis |
| Model lokal sangat lambat | RAM penuh (Neo4j + Langfuse + Qwen3-8B) | Matikan profile `day5` saat memakai model lokal |
| Validasi Zod gagal di model lokal | Model tidak patuh JSON schema | Wajar; bahas di sesi. Coba model lebih besar atau `temperature: 0` |
| Streaming chat muncul sekaligus | Proxy mem-buffer SSE | Di produksi `nginx.conf` sudah `proxy_buffering off` |
