/**
 * API kedua (port 3002) dengan LLM lokal oMLX, untuk membandingkan cloud vs lokal (Lab 1 & Lab 5).
 *   bun run dev:api:local
 * Embedding tetap dari .env agar retrieval sama dengan API utama (port 3000).
 *
 * Model lokal diambil dari .env, urutan prioritas:
 *   LOCAL_LLM_BASE_URL / LOCAL_LLM_API_KEY / LOCAL_LLM_MODEL
 *   -> CUSTOMER_LLM_BASE_URL / CUSTOMER_LLM_API_KEY / CUSTOMER_LLM_MODEL (Lab 4)
 *   -> default oMLX: http://localhost:8000/v1, "omlx", Qwen3-8B-4bit
 * Isi LOCAL_LLM_API_KEY (atau CUSTOMER_LLM_API_KEY) bila API key diaktifkan di Settings oMLX.
 */
const e = process.env;
// API ini berjalan langsung di Mac (bukan di container), jadi host.docker.internal -> localhost
const baseURL = (e.LOCAL_LLM_BASE_URL || e.CUSTOMER_LLM_BASE_URL || "http://localhost:8000/v1").replace("host.docker.internal", "localhost");
const apiKey = e.LOCAL_LLM_API_KEY || e.CUSTOMER_LLM_API_KEY || "omlx";
const model = e.LOCAL_LLM_MODEL || e.CUSTOMER_LLM_MODEL || "Qwen3-8B-4bit";

console.log(`[dev:api:local] port 3002, LLM ${model} di ${baseURL}`);
const proc = Bun.spawn(["bun", "--env-file=../../.env", "--watch", "src/server.ts"], {
  cwd: new URL("../apps/api", import.meta.url).pathname,
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...e,
    PORT: "3002",
    LLM_BASE_URL: baseURL,
    LLM_API_KEY: apiKey,
    LLM_MODEL: model,
    ...(e.CUSTOMER_LLM_BASE_URL ? { CUSTOMER_LLM_BASE_URL: e.CUSTOMER_LLM_BASE_URL.replace("host.docker.internal", "localhost") } : {}),
  },
});
process.on("SIGINT", () => proc.kill("SIGINT"));
process.exit(await proc.exited);
