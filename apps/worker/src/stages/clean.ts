import type { Page, PipelineContext, StageResult } from "../types";

/**
 * Tahap 2 - CLEAN: rapikan teks hasil parsing agar chunk dan embedding lebih bersih.
 *  - normalisasi unicode, hapus karakter kontrol
 *  - sambung kata yang terpotong tanda hubung di akhir baris
 *  - hapus nomor halaman dan header/footer yang berulang di banyak halaman
 *  - rapikan spasi dan baris kosong
 */

const PAGE_NUMBER = /^\s*(halaman|hal\.?|page)?\s*\d{1,4}(\s*(dari|of|\/)\s*\d{1,4})?\s*$/i;

export function cleanPages(pages: Page[]) {
  const stats = { pageNumbers: 0, repeatedLines: 0, hyphenFixes: 0, charsBefore: 0, charsAfter: 0 };

  // Baris yang muncul di >= 50% halaman (minimal 3 halaman) dianggap header/footer
  const lineFreq = new Map<string, number>();
  for (const p of pages) {
    for (const line of new Set(p.text.split("\n").map((l) => l.trim()).filter(Boolean))) {
      lineFreq.set(line, (lineFreq.get(line) ?? 0) + 1);
    }
  }
  const repeated = new Set(
    pages.length >= 3 ? [...lineFreq].filter(([line, n]) => n / pages.length >= 0.5 && line.length < 120).map(([l]) => l) : [],
  );

  const cleaned = pages.map((p) => {
    stats.charsBefore += p.text.length;
    let text = p.text.normalize("NFKC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F­]/g, "");
    text = text.replace(/(\p{L})-\n(\p{L})/gu, (_m, a, b) => {
      stats.hyphenFixes++;
      return a + b;
    });
    const lines = text.split("\n").filter((line) => {
      const t = line.trim();
      if (PAGE_NUMBER.test(t) && t.length > 0) {
        stats.pageNumbers++;
        return false;
      }
      if (repeated.has(t)) {
        stats.repeatedLines++;
        return false;
      }
      return true;
    });
    text = lines
      .map((l) => l.replace(/[ \t]+/g, " ").trimEnd())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    stats.charsAfter += text.length;
    return { page: p.page, text };
  });
  return { pages: cleaned, stats, repeatedLines: [...repeated].slice(0, 10) };
}

export async function cleanStage(ctx: PipelineContext): Promise<StageResult> {
  const { pages, stats, repeatedLines } = cleanPages(ctx.pages);
  ctx.pages = pages.filter((p) => p.text.length > 0);
  if (ctx.pages.length === 0) throw new Error("Dokumen kosong setelah cleaning (parsing/OCR tidak menghasilkan teks)");
  return {
    message: `${stats.charsBefore} -> ${stats.charsAfter} karakter, ${stats.repeatedLines} baris header/footer dihapus`,
    detail: { ...stats, repeatedLines },
  };
}
