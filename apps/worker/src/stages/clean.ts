import type { Page, PipelineContext, StageResult } from "../types";

/**
 * Tahap 2 - CLEAN: rapikan teks hasil parsing agar chunk dan embedding lebih bersih.
 *  - normalisasi unicode, hapus karakter kontrol
 *  - sambung kata yang terpotong tanda hubung di akhir baris
 *  - hapus nomor halaman dan header/footer yang berulang di banyak halaman
 *  - rapikan spasi dan baris kosong
 */

const PAGE_NUMBER = /^\s*(halaman|hal\.?|page)?\s*\d{1,4}(\s*(dari|of|\/)\s*\d{1,4})?\s*$/i;

void PAGE_NUMBER;
export function cleanPages(pages: Page[]) {
  return { pages, stats: {}, repeatedLines: [] as string[] };
}

export async function cleanStage(ctx: PipelineContext): Promise<StageResult> {
  // TODO Lab 2: normalisasi teks, hapus nomor halaman dan header/footer berulang. Lihat docs/labs/lab-2.md langkah 4.
  throw new Error("TODO Lab 2: implementasikan cleanStage");
}
