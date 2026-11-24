/**
 * Lab 5: impor hasil promptfoo ke tabel eval_runs agar tampil di halaman Evaluasi.
 *   npx promptfoo@latest eval -c evals/promptfooconfig.yaml -o evals/output/quality.json
 *   bun run eval:import evals/output/quality.json quality
 *   bun run eval:import evals/output/redteam.json redteam
 * Satu baris eval_runs dibuat per provider (mis. OpenAI vs model lokal).
 */
import { db, evalRuns, pool } from "../packages/shared/src/db";

const [file, kind = "quality"] = process.argv.slice(2);
if (!file) {
  console.error("usage: bun run eval:import <promptfoo-output.json> [quality|redteam]");
  process.exit(1);
}
type Component = { assertion?: { type?: string; metric?: string }; score: number; pass: boolean };
type Row = {
  success: boolean;
  score: number;
  latencyMs?: number;
  provider?: { id?: string; label?: string };
  gradingResult?: { componentResults?: Component[] };
  metadata?: Record<string, unknown>;
  vars?: Record<string, unknown>;
};

const json = await Bun.file(file).json();
const rows: Row[] = json.results?.results ?? json.results ?? [];
const byProvider = new Map<string, Row[]>();
for (const r of rows) {
  const label = r.provider?.label ?? r.provider?.id ?? "unknown";
  byProvider.set(label, [...(byProvider.get(label) ?? []), r]);
}

for (const [label, list] of byProvider) {
  const summary: Record<string, number> = {
    tests: list.length,
    passRate: list.filter((r) => r.success).length / list.length,
    avgLatencyMs: Math.round(list.reduce((n, r) => n + (r.latencyMs ?? 0), 0) / list.length),
  };
  const perMetric = new Map<string, number[]>();
  for (const r of list) {
    for (const c of r.gradingResult?.componentResults ?? []) {
      const key = c.assertion?.metric ?? c.assertion?.type ?? "other";
      perMetric.set(key, [...(perMetric.get(key) ?? []), c.score]);
    }
  }
  for (const [k, v] of perMetric) summary[k] = v.reduce((a, b) => a + b, 0) / v.length;
  await db.insert(evalRuns).values({
    kind,
    label,
    summary,
    results: list.map((r) => ({ success: r.success, score: r.score, vars: r.vars, metadata: r.metadata })),
  });
  console.log(label, summary);
}
await pool.end();
