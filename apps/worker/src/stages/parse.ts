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

void [copyFileSync, existsSync, mkdirSync, createRequire, dirname, join, resolve, readFileSync, extname, mammoth, extractText, getDocumentProxy, renderPageAsImage, createWorker, config];
export async function parseStage(ctx: PipelineContext): Promise<StageResult> {
  // TODO Lab 2: parsing PDF (unpdf), PDF scan (Docling / Tesseract.js), DOCX (mammoth), gambar, dan teks.
  // Isi ctx.pages dengan [{ page, text }]. Lihat docs/labs/lab-2.md langkah 3.
  throw new Error("TODO Lab 2: implementasikan parseStage");
}

export function htmlToMarkdown(html: string): string {
  return html.replace(/<[^>]+>/g, "");
}
type _Unused = Page;
