import { config } from "@rag/shared/config";
import { maskWithRegex, PII_PATTERNS } from "@rag/shared/pii";
import type { PipelineContext, StageResult } from "../types";

/**
 * Tahap 3 - PII: hapus data pribadi SEBELUM teks di-chunk, di-embed, dan dikirim ke LLM.
 * Microsoft Presidio (REST API):
 *   analyzer   POST /analyze    -> posisi entitas PII
 *   anonymizer POST /anonymize  -> ganti entitas dengan <TIPE_ENTITAS>
 * Format Indonesia (NIK, NPWP, HP, rekening) ditambahkan sebagai ad-hoc recognizer.
 * Jika Presidio tidak berjalan, dipakai fallback regex (packages/shared/src/pii-patterns.ts).
 */

/**
 * Entitas bawaan Presidio yang dipakai. Sengaja TIDAK memakai:
 *  - PERSON: model NER bawaan (spaCy bahasa Inggris) banyak salah pada teks Indonesia
 *    (mis. "Kepala Cabang" dianggap nama orang). Nama ditangani pola berbasis label di pii-patterns.ts.
 *    Coba tambahkan "PERSON" di sini lalu proses ulang dokumen untuk melihat false positive-nya.
 *  - DATE_TIME / LOCATION: akan merusak isi SOP (tanggal berlaku, nama kota).
 */
export const PRESIDIO_ENTITIES = ["EMAIL_ADDRESS", "CREDIT_CARD", "IBAN_CODE"];

type AnalyzerResult = { entity_type: string; start: number; end: number; score: number };

const adHocRecognizers = PII_PATTERNS.filter((p) => p.entity.startsWith("ID_") && !p.group).map((p) => ({
  name: `${p.entity}_recognizer`,
  supported_language: "en",
  supported_entity: p.entity,
  patterns: [{ name: p.entity.toLowerCase(), regex: p.regex.source, score: p.score }],
  context: p.context,
}));

export async function maskWithPresidio(text: string) {
  const analyzeRes = await fetch(`${config.PRESIDIO_ANALYZER_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language: "en",
      score_threshold: 0.6,
      entities: [...PRESIDIO_ENTITIES, ...adHocRecognizers.map((r) => r.supported_entity)],
      ad_hoc_recognizers: adHocRecognizers,
    }),
  });
  if (!analyzeRes.ok) throw new Error(`Presidio analyzer HTTP ${analyzeRes.status}: ${await analyzeRes.text()}`);
  const results = (await analyzeRes.json()) as AnalyzerResult[];

  const anonRes = await fetch(`${config.PRESIDIO_ANONYMIZER_URL}/anonymize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, analyzer_results: results, anonymizers: { DEFAULT: { type: "replace" } } }),
  });
  if (!anonRes.ok) throw new Error(`Presidio anonymizer HTTP ${anonRes.status}`);
  const anon = (await anonRes.json()) as { text: string; items: { entity_type: string }[] };

  const counts: Record<string, number> = {};
  for (const item of anon.items) counts[item.entity_type] = (counts[item.entity_type] ?? 0) + 1;
  return { text: anon.text, counts };
}

export async function piiStage(ctx: PipelineContext): Promise<StageResult> {
  let method = "presidio";
  if (!config.PRESIDIO_ANALYZER_URL || !config.PRESIDIO_ANONYMIZER_URL) method = "regex";

  const counts: Record<string, number> = {};
  const pages = [];
  for (const p of ctx.pages) {
    let masked: { text: string; counts: Record<string, number> };
    if (method === "presidio") {
      try {
        masked = await maskWithPresidio(p.text);
        // lapis kedua: regex menangkap format yang lolos (mis. rekening dengan spasi)
        const second = maskWithRegex(masked.text);
        for (const [k, v] of Object.entries(second.counts)) masked.counts[k] = (masked.counts[k] ?? 0) + v;
        masked.text = second.text;
      } catch (err) {
        ctx.log(`Presidio tidak bisa dihubungi (${(err as Error).message}); memakai fallback regex`);
        method = "regex";
        masked = maskWithRegex(p.text);
      }
    } else {
      masked = maskWithRegex(p.text);
    }
    for (const [k, v] of Object.entries(masked.counts)) counts[k] = (counts[k] ?? 0) + v;
    pages.push({ page: p.page, text: masked.text });
  }

  ctx.pages = pages;
  ctx.piiCounts = counts;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { message: `${total} entitas PII dihapus (${method})`, detail: { method, counts } };
}
