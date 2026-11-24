import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import mammoth from "mammoth";
import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";
import { createWorker } from "tesseract.js";
import { config } from "@rag/shared/config";
import type { Page, PipelineContext, StageResult } from "../types";

/**
 * Tahap 1 - PARSE: ubah file mentah menjadi teks per halaman.
 *   PDF digital -> unpdf
 *   PDF hasil scan (hampir tanpa teks) -> Docling (jika DOCLING_URL diisi) atau OCR Tesseract.js
 *   DOCX -> mammoth (HTML, lalu heading/list/tabel diubah ke format markdown agar struktur tetap ada)
 *   PNG/JPG -> OCR Tesseract.js
 *   TXT/MD -> dibaca langsung
 */

/** Rata-rata karakter per halaman di bawah ini dianggap PDF hasil scan. */
export const SCANNED_THRESHOLD = 50;

export async function parseStage(ctx: PipelineContext): Promise<StageResult> {
  const { doc } = ctx;
  const buffer = readFileSync(doc.storagePath);
  const ext = extname(doc.storagePath).toLowerCase();

  if (ext === ".pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text, totalPages } = await extractText(pdf, { mergePages: false });
    const avgChars = text.reduce((n, t) => n + t.trim().length, 0) / Math.max(totalPages, 1);

    if (avgChars >= SCANNED_THRESHOLD) {
      ctx.pages = text.map((t, i) => ({ page: i + 1, text: t }));
      return { message: `PDF digital, ${totalPages} halaman`, detail: { method: "unpdf", pages: totalPages, avgChars: Math.round(avgChars) } };
    }

    ctx.log(`PDF terdeteksi hasil scan (rata-rata ${Math.round(avgChars)} karakter/halaman)`);
    if (config.DOCLING_URL) {
      try {
        ctx.pages = await parseWithDocling(buffer, doc.filename);
        return { message: `PDF scan via Docling, ${ctx.pages.length} halaman`, detail: { method: "docling", pages: ctx.pages.length } };
      } catch (err) {
        ctx.log(`Docling gagal (${(err as Error).message}), beralih ke Tesseract.js`);
      }
    }
    const pages: Page[] = [];
    for (let p = 1; p <= totalPages; p++) {
      const png = await renderPageAsImage(pdf, p, { scale: 2, canvasImport: () => import("@napi-rs/canvas") });
      pages.push({ page: p, text: await ocr(Buffer.from(png)) });
      ctx.log(`OCR halaman ${p}/${totalPages}`);
    }
    ctx.pages = pages;
    return { message: `PDF scan via OCR Tesseract.js, ${totalPages} halaman`, detail: { method: "tesseract", pages: totalPages } };
  }

  if (ext === ".docx") {
    const { value: html, messages } = await mammoth.convertToHtml({ buffer });
    ctx.pages = [{ page: 1, text: htmlToMarkdown(html) }];
    return { message: "DOCX diparsing dengan mammoth", detail: { method: "mammoth", warnings: messages.length } };
  }

  if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") {
    ctx.pages = [{ page: 1, text: await ocr(buffer) }];
    return { message: "Gambar diproses dengan OCR", detail: { method: "tesseract" } };
  }

  ctx.pages = [{ page: 1, text: buffer.toString("utf8") }];
  return { message: "Teks dibaca langsung", detail: { method: "text" } };
}

/**
 * Data bahasa Tesseract (ind + eng) diambil dari paket npm @tesseract.js-data/*,
 * sehingga OCR tetap jalan tanpa unduhan dari CDN (cocok untuk jaringan kantor yang ketat).
 */
const TESSDATA = resolve(".tessdata");
function ensureTessdata() {
  mkdirSync(TESSDATA, { recursive: true });
  const require = createRequire(import.meta.url);
  for (const lang of ["ind", "eng"]) {
    const target = join(TESSDATA, `${lang}.traineddata.gz`);
    if (existsSync(target)) continue;
    const pkgDir = dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`));
    copyFileSync(join(pkgDir, "4.0.0_best_int", `${lang}.traineddata.gz`), target);
  }
}

/** OCR Bahasa Indonesia + Inggris. */
async function ocr(image: Buffer): Promise<string> {
  ensureTessdata();
  const worker = await createWorker(["ind", "eng"], 1, {
    langPath: TESSDATA,
    cachePath: TESSDATA,
    errorHandler: (err) => console.error("[ocr]", err),
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

/** Docling-serve: konversi ke markdown dengan OCR; pemisah halaman memakai placeholder. */
async function parseWithDocling(buffer: Buffer, filename: string): Promise<Page[]> {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), filename);
  form.append("to_formats", "md");
  form.append("do_ocr", "true");
  form.append("force_ocr", "true");
  form.append("ocr_lang", "id");
  form.append("ocr_lang", "en");
  form.append("image_export_mode", "placeholder");
  form.append("md_page_break_placeholder", "<!-- page-break -->");
  const res = await fetch(`${config.DOCLING_URL}/v1/convert/file`, { method: "POST", body: form, signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`Docling HTTP ${res.status}`);
  const json = (await res.json()) as { document?: { md_content?: string } };
  const md = json.document?.md_content ?? "";
  return md.split("<!-- page-break -->").map((text, i) => ({ page: i + 1, text }));
}

/** Ubah HTML mammoth menjadi markdown sederhana agar heading dan tabel tetap terbaca. */
export function htmlToMarkdown(html: string): string {
  return html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, " | ")
    .replace(/<tr[^>]*>/gi, "| ")
    .replace(/<\/tr>/gi, " |\n")
    .replace(/<\/p>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
