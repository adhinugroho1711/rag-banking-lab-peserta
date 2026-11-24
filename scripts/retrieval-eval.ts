/**
 * Lab 3: ukur kualitas retrieval dengan Hit@k dan MRR pada evals/dataset.yaml.
 *   bun run retrieval:eval              -> bandingkan vector, hybrid, hybrid_rerank
 *   bun run retrieval:eval -- --save    -> simpan ringkasan ke tabel eval_runs (tampil di halaman Evaluasi)
 * Hit@k : persentase pertanyaan yang chunk benarnya muncul di k hasil teratas
 * MRR   : rata-rata 1/peringkat chunk benar pertama (1 = selalu di urutan pertama)
 */
import { retrieve, type SearchMode } from "../apps/api/src/rag/retriever";
import { config } from "../packages/shared/src/config";
import { db, evalRuns, pool } from "../packages/shared/src/db";

type Case = { vars: { question: string; doc: string; must_contain: string }; metadata?: { access?: string } };
const K = 5;
const cases = Bun.YAML.parse(await Bun.file(new URL("../evals/dataset.yaml", import.meta.url)).text()) as Case[];
const modes: SearchMode[] = ["vector", "hybrid", "hybrid_rerank"];
const save = process.argv.includes("--save");

for (const mode of modes) {
  let hits = 0;
  let rr = 0;
  const rows = [];
  for (const c of cases) {
    const results = await retrieve(c.vars.question, { mode, k: K, role: "admin" });
    const rank = results.findIndex((r) => r.title.startsWith(c.vars.doc) && r.content.includes(c.vars.must_contain)) + 1;
    if (rank > 0) {
      hits++;
      rr += 1 / rank;
    }
    rows.push({ question: c.vars.question, rank: rank || "-" });
  }
  const summary = { [`hit@${K}`]: hits / cases.length, mrr: rr / cases.length, questions: cases.length };
  console.log(`\n=== ${mode}  (embedding: ${config.EMBEDDING_MODEL})`);
  console.table(rows);
  console.log(`Hit@${K} = ${(summary[`hit@${K}`] as number).toFixed(2)}   MRR = ${summary.mrr.toFixed(2)}`);
  if (save) await db.insert(evalRuns).values({ kind: "retrieval", label: `${config.EMBEDDING_MODEL} / ${mode}`, summary, results: rows });
}
await pool.end();
process.exit(0);
