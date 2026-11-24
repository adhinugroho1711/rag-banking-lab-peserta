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

void [config, maskWithRegex, PII_PATTERNS];
type _Unused = AnalyzerResult;
export async function piiStage(ctx: PipelineContext): Promise<StageResult> {
  // TODO Lab 2: panggil Presidio analyzer + anonymizer (dengan ad-hoc recognizer format Indonesia),
  // simpan teks yang sudah dimasking ke ctx.pages dan jumlahnya ke ctx.piiCounts. Lihat docs/labs/lab-2.md langkah 5.
  throw new Error("TODO Lab 2: implementasikan piiStage");
}
