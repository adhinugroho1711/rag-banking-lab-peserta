// Menjalankan migrasi Drizzle (folder packages/shared/drizzle) dengan pesan error yang jelas.
// Dipakai oleh `bun run db:migrate` dan oleh container API saat start.
// (drizzle-kit migrate sering gagal tanpa pesan apa pun, mis. saat Postgres belum jalan.)
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { Pool } from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL belum di-set. Salin .env.example ke .env di root repo, lalu jalankan dari root: bun run db:migrate");
  process.exit(1);
}

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const target = url.replace(/\/\/([^:@/]+):[^@]*@/, "//$1:***@");
const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 });

function hint(err: any): string {
  const code = err?.code ?? err?.cause?.code;
  const msg = String(err?.message ?? err);
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND")
    return "Postgres tidak bisa dihubungi. Jalankan `docker compose up -d postgres` lalu tunggu status healthy (`docker compose ps`).";
  if (code === "28P01" || code === "3D000" || code === "28000")
    return "Login/database ditolak. Kemungkinan port 5432 dipakai Postgres lokal (Postgres.app/Homebrew), bukan container. Matikan Postgres lokal (mis. `brew services stop postgresql`) atau ubah port di docker-compose.yml dan DATABASE_URL.";
  if (/extension "vector"|vector\.control/i.test(msg))
    return "Extension pgvector tidak tersedia. Pastikan memakai container `pgvector/pgvector:pg17` dari docker-compose.yml, bukan Postgres lokal.";
  return "";
}

try {
  console.log(`Menjalankan migrasi ke ${target} ...`);
  await migrate(drizzle(pool), { migrationsFolder });
  // Data nasabah sintetis + role read-only untuk fitur chat data nasabah (di luar skema Drizzle).
  await pool.query(readFileSync(fileURLToPath(new URL("../sql/customers.sql", import.meta.url)), "utf8"));
  console.log("Data nasabah sintetis (schema core) dan role rag_readonly siap.");
  console.log("Migrasi selesai.");
} catch (err: any) {
  const cause = err?.cause ?? err;
  console.error("Migrasi GAGAL:", cause?.message ?? cause);
  if (cause?.code) console.error("Kode error:", cause.code);
  const h = hint(err);
  if (h) console.error("Saran:", h);
  process.exitCode = 1;
} finally {
  await pool.end();
}
