import { defineConfig } from "drizzle-kit";

// Baca .env di root repo tanpa paket dotenv (Node >= 20.12 / Bun).
// Dipakai oleh db:generate dan db:studio; db:migrate memakai src/migrate.ts.
if (!process.env.DATABASE_URL) {
  try {
    (process as any).loadEnvFile("../../.env"); // cwd = packages/shared
  } catch {
    /* .env tidak ada: pakai environment yang sudah di-set */
  }
}

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
  verbose: true,
});
