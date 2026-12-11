/**
 * Lab 5: akurasi router RAG vs database (fitur chat data nasabah dari Lab 4).
 *   bun --env-file=.env scripts/router-eval.ts           -> tabel hasil + akurasi
 *   bun --env-file=.env scripts/router-eval.ts --save    -> simpan ringkasan ke eval_runs (halaman Evaluasi)
 *
 * Logika keputusan sama dengan graph: aturan deterministik dulu (CIF / nomor rekening),
 * LLM LOKAL (CUSTOMER_LLM_MODEL) hanya untuk pertanyaan ambigu. Bandingkan beberapa model lokal
 * dengan mengganti CUSTOMER_LLM_MODEL, mis. Qwen3-8B-4bit vs model lain yang dimuat di oMLX.
 */
import { detectCustomerIntent, routeCustomerQuestion } from "../apps/api/src/rag/customer/router";
import { localModelInfo } from "../apps/api/src/rag/customer/local-llm";
import { db, evalRuns, pool } from "../packages/shared/src/db";

/** chart: "line" | "bar" bila pertanyaan meminta grafik; tanpa field = tidak boleh ada grafik. */
type Case = { role: "admin" | "editor" | "user"; q: string; expected: string; tools?: string[]; chart?: string };
const cases = Bun.YAML.parse(await Bun.file(new URL("../evals/router-cases.yaml", import.meta.url)).text()) as Case[];

/** Sama dengan urutan di graph: guard_input (aturan role) -> customer_router (khusus admin). */
async function decide(c: Case): Promise<{ got: string; method: string; tools: string[]; chart?: string }> {
  const intent = detectCustomerIntent(c.q);
  if (intent.hasIdentifier && c.role !== "admin") return { got: "ditolak", method: "aturan", tools: [] };
  if (c.role !== "admin" || !(intent.hasIdentifier || intent.mentionsCustomer)) return { got: "dokumen", method: "aturan", tools: [] };
  const r = await routeCustomerQuestion(c.q, intent);
  return { got: r.source, method: r.method, tools: r.tools, chart: r.chart };
}

const rows = [];
let correct = 0;
let toolOk = 0;
let toolCases = 0;
let llmCalls = 0;
for (const c of cases) {
  const started = Date.now();
  let res: { got: string; method: string; tools: string[]; chart?: string };
  try {
    res = await decide(c);
  } catch (err) {
    res = { got: `error: ${(err as Error).message.slice(0, 40)}`, method: "llm", tools: [] };
  }
  if (res.method === "llm") llmCalls++;
  // jalur data juga dinilai dari deteksi grafik (diminta / tidak diminta)
  const chartOk = !["database", "gabungan"].includes(c.expected) || (c.chart ?? null) === (res.chart ?? null);
  const ok = res.got === c.expected && chartOk;
  if (ok) correct++;
  if (c.tools) {
    toolCases++;
    if ([...c.tools].sort().join() === [...res.tools].sort().join()) toolOk++;
  }
  rows.push({ role: c.role, pertanyaan: c.q.slice(0, 60), harapan: c.expected, hasil: res.got + (res.chart ? ` +grafik ${res.chart}` : ""), cara: res.method, ok: ok ? "✓" : "✗", ms: Date.now() - started });
}

const summary = {
  accuracy: correct / cases.length,
  tool_accuracy: toolCases ? toolOk / toolCases : null,
  llm_calls: llmCalls,
  questions: cases.length,
};
console.log(`\n=== Router data nasabah  (model lokal: ${localModelInfo.model} @ ${localModelInfo.baseURL})`);
console.table(rows);
console.log(`Akurasi router = ${summary.accuracy.toFixed(2)}   Akurasi pilihan tool = ${summary.tool_accuracy?.toFixed(2)}   Panggilan LLM = ${llmCalls}/${cases.length}`);
if (process.argv.includes("--save")) {
  await db.insert(evalRuns).values({ kind: "router", label: `lokal:${localModelInfo.model}`, summary, results: rows });
  console.log("Tersimpan di eval_runs (kind=router).");
}
await pool.end();
process.exit(0);
