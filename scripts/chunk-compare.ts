/**
 * Lab 2 (opsional): bandingkan strategi chunking pada satu dokumen tanpa menyimpan apa pun.
 *   bun run chunk:compare sample-docs/SOP-001_Pembukaan_Rekening_Tabungan.pdf [ukuran] [overlap]
 */
import { basename } from "node:path";
import { parseStage } from "../apps/worker/src/stages/parse";
import { cleanStage } from "../apps/worker/src/stages/clean";
import { chunkPages, type ChunkStrategy } from "../apps/worker/src/stages/chunk";
import type { PipelineContext } from "../apps/worker/src/types";

const [file, sizeArg, overlapArg] = process.argv.slice(2);
if (!file) {
  console.error("contoh: bun run chunk:compare sample-docs/SOP-001_Pembukaan_Rekening_Tabungan.pdf 800 100");
  process.exit(1);
}
const size = Number(sizeArg ?? 1000);
const overlap = Number(overlapArg ?? 150);

const ctx = {
  doc: { storagePath: file, filename: basename(file), title: basename(file) },
  pages: [],
  piiCounts: {},
  chunks: [],
  chunkIds: [],
  log: (m: string) => console.log("  ", m),
} as unknown as PipelineContext;
await parseStage(ctx);
await cleanStage(ctx);

const strategies: ChunkStrategy[] = ["fixed", "recursive", "structure"];
const rows = [];
for (const s of strategies) {
  const chunks = await chunkPages(ctx.pages, s, size, overlap);
  const lens = chunks.map((c) => c.content.length);
  // chunk yang berakhir di tengah kalimat (tidak diakhiri . : ; ) atau baris baru)
  const cut = chunks.filter((c) => !/[.:;)\]]\s*$/.test(c.content.trim())).length;
  rows.push({
    strategi: s,
    jumlah: chunks.length,
    rata2: Math.round(lens.reduce((a, b) => a + b, 0) / lens.length),
    min: Math.min(...lens),
    max: Math.max(...lens),
    terpotong: `${Math.round((cut / chunks.length) * 100)}%`,
    "punya section": chunks.filter((c) => c.metadata.section).length,
  });
  console.log(`\n--- contoh chunk #2 (${s}) ---\n${chunks[1]?.content.slice(0, 400) ?? "-"}`);
}
console.log(`\nUkuran ${size}, overlap ${overlap}`);
console.table(rows);
process.exit(0);
