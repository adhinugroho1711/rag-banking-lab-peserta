import { CharacterTextSplitter, RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { chunks, db } from "@rag/shared/db";
import type { ChunkDraft, Page, PipelineContext, StageResult } from "../types";

/**
 * Tahap 4 - CHUNK: potong teks menjadi chunk + metadata (halaman, bagian/section).
 * Strategi (CHUNK_STRATEGY):
 *   fixed     : potong tiap N karakter (baseline, sering memotong di tengah kalimat)
 *   recursive : RecursiveCharacterTextSplitter (paragraf -> kalimat -> kata)
 *   structure : potong per heading (BAB, Pasal, "1.2 Judul", "# Judul"), lalu recursive
 *               jika masih terlalu panjang; judul bagian ditempel di awal chunk.
 */
export type ChunkStrategy = "fixed" | "recursive" | "structure";

/** Pola heading umum di SOP/kebijakan bank. */
export const HEADING = /^(#{1,3}\s+.+|BAB\s+[IVXLC\d]+\b.*|Pasal\s+\d+.*|Bagian\s+\w+.*|\d+(\.\d+){0,2}\.?\s+[A-Z][^.!?]{2,80})$/;

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

type Section = { heading?: string; text: string; page: number };

/** Gabungkan halaman menjadi section berdasarkan heading, dengan mencatat halaman awal tiap section. */
export function splitSections(pages: Page[]): Section[] {
  const sections: Section[] = [];
  let current: Section = { text: "", page: pages[0]?.page ?? 1 };
  for (const p of pages) {
    for (const line of p.text.split("\n")) {
      const t = line.trim();
      if (HEADING.test(t)) {
        if (current.text.trim()) sections.push(current);
        current = { heading: t.replace(/^#+\s*/, ""), text: "", page: p.page };
      } else {
        if (!current.text.trim()) current.page = p.page;
        current.text += line + "\n";
      }
    }
  }
  if (current.text.trim()) sections.push(current);
  return sections;
}

/** Cari halaman sebuah potongan teks dengan mencocokkan awal chunk ke teks per halaman. */
function locatePage(pages: Page[], content: string): number | undefined {
  const probe = content.slice(0, 60);
  return pages.find((p) => p.text.includes(probe))?.page;
}

export async function chunkPages(
  pages: Page[],
  strategy: ChunkStrategy = config.CHUNK_STRATEGY,
  size = config.CHUNK_SIZE,
  overlap = config.CHUNK_OVERLAP,
): Promise<ChunkDraft[]> {
  const full = pages.map((p) => p.text).join("\n\n");

  if (strategy === "fixed") {
    const splitter = new CharacterTextSplitter({ separator: "", chunkSize: size, chunkOverlap: overlap });
    const parts = await splitter.splitText(full);
    return parts.map((content) => ({ content, tokenCount: estimateTokens(content), metadata: { page: locatePage(pages, content), strategy } }));
  }

  const recursive = new RecursiveCharacterTextSplitter({
    chunkSize: size,
    chunkOverlap: overlap,
    separators: ["\n\n", "\n", ". ", "; ", ", ", " ", ""],
  });

  if (strategy === "recursive") {
    const parts = await recursive.splitText(full);
    return parts.map((content) => ({ content, tokenCount: estimateTokens(content), metadata: { page: locatePage(pages, content), strategy } }));
  }

  // structure
  const out: ChunkDraft[] = [];
  for (const section of splitSections(pages)) {
    const body = section.text.trim();
    const parts = body.length <= size ? [body] : await recursive.splitText(body);
    for (const part of parts) {
      // contextual header: chunk tetap bermakna walau dibaca terpisah dari dokumennya
      const content = section.heading ? `${section.heading}\n${part}` : part;
      out.push({
        content,
        tokenCount: estimateTokens(content),
        metadata: { page: locatePage(pages, part) ?? section.page, section: section.heading, strategy },
      });
    }
  }
  // gabungkan chunk yang terlalu kecil (< 15% ukuran) ke chunk sebelumnya dalam section yang sama
  return out.reduce<ChunkDraft[]>((acc, c) => {
    const prev = acc.at(-1);
    if (prev && c.content.length < size * 0.15 && prev.metadata.section === c.metadata.section) {
      prev.content += "\n" + c.content.replace(`${c.metadata.section}\n`, "");
      prev.tokenCount = estimateTokens(prev.content);
    } else acc.push(c);
    return acc;
  }, []);
}

export async function chunkStage(ctx: PipelineContext): Promise<StageResult> {
  const drafts = (await chunkPages(ctx.pages)).filter((c) => c.content.trim().length > 20);
  if (drafts.length === 0) throw new Error("Tidak ada chunk yang dihasilkan");

  await db.delete(chunks).where(eq(chunks.documentId, ctx.doc.id));
  const rows = await db
    .insert(chunks)
    .values(
      drafts.map((c, i) => ({
        documentId: ctx.doc.id,
        chunkIndex: i,
        content: c.content,
        tokenCount: c.tokenCount,
        metadata: { ...c.metadata, title: ctx.doc.title, category: ctx.doc.category },
      })),
    )
    .returning({ id: chunks.id });

  ctx.chunks = drafts;
  ctx.chunkIds = rows.map((r) => r.id);
  const sizes = drafts.map((c) => c.content.length);
  return {
    message: `${drafts.length} chunk (${config.CHUNK_STRATEGY}, ukuran ${config.CHUNK_SIZE}, overlap ${config.CHUNK_OVERLAP})`,
    detail: {
      strategy: config.CHUNK_STRATEGY,
      count: drafts.length,
      avgChars: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length),
      minChars: Math.min(...sizes),
      maxChars: Math.max(...sizes),
      sections: new Set(drafts.map((c) => c.metadata.section).filter(Boolean)).size,
    },
  };
}
