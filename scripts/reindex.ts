/**
 * Lab 3: index ulang dokumen yang chunk-nya belum di-embed dengan EMBEDDING_MODEL saat ini.
 * Jalankan setelah mengganti EMBEDDING_MODEL di .env (mis. dari bge-m3-mlx-fp16 di oMLX ke BAAI/bge-m3 di HF).
 *   bun run reindex          -> hanya dokumen yang modelnya berbeda
 *   bun run reindex -- --all -> semua dokumen
 */
import { config } from "../packages/shared/src/config";
import { db, pool, sql } from "../packages/shared/src/db";
import { enqueueIngest, getBoss } from "../packages/shared/src/queue";

const all = process.argv.includes("--all");
const { rows } = await db.execute<{ id: string; title: string }>(sql`
  SELECT d.id, d.title FROM documents d
  WHERE ${all ? sql`true` : sql`EXISTS (SELECT 1 FROM chunks c WHERE c.document_id = d.id
        AND (c.embedding_model IS DISTINCT FROM ${config.EMBEDDING_MODEL}))`}`);

for (const d of rows) {
  await enqueueIngest(d.id);
  console.log(`antre ulang: ${d.title}`);
}
console.log(`${rows.length} dokumen dikirim ke antrean (model aktif: ${config.EMBEDDING_MODEL})`);
await (await getBoss()).stop({ graceful: true });
await pool.end();
process.exit(0);
