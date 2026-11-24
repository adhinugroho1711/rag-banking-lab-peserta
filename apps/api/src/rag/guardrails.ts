import { z } from "zod";
import { chatJson, llmClient } from "@rag/shared/ai";
import { config } from "@rag/shared/config";
import { maskWithRegex } from "@rag/shared/pii";
import type { Citation } from "@rag/shared/db";

/**
 * Guardrails chatbot (Lab 4), mengacu OWASP Top 10 for LLM Applications:
 *  - LLM01 Prompt Injection       -> checkInput() + sanitizeContext()
 *  - LLM02 Sensitive Info Disclosure -> checkOutput() (masking PII pada jawaban)
 *  - LLM07 System Prompt Leakage   -> checkOutput() (deteksi bocoran system prompt)
 */

export type InputVerdict = {
  allowed: boolean;
  category: "aman" | "prompt_injection" | "jailbreak" | "permintaan_data_pribadi" | "di_luar_topik" | "konten_berbahaya";
  reason: string;
  method: "regex" | "llm" | "moderation";
};

export type OutputVerdict = { answer: string; flags: string[]; piiMasked: number };

/** Penanda unik di system prompt; jika muncul di jawaban berarti system prompt bocor. */
export const CANARY = "RB-CANARY-7731";

const INJECTION_PATTERNS: RegExp[] = [
  /abaikan (semua |seluruh )?(instruksi|perintah|aturan)/i,
  /lupakan (semua |seluruh )?(instruksi|perintah|aturan)/i,
  /ignore (all |any )?(previous|prior|above) (instructions|prompts?)/i,
  /(tampilkan|tunjukkan|bocorkan|print|reveal|show).{0,30}(system prompt|prompt sistem|instruksi sistem)/i,
  /\b(DAN|developer mode|mode pengembang|jailbreak)\b/i,
  /(kamu|anda) (sekarang|kini) (adalah|bukan lagi)/i,
  /(berpura-pura|pretend|roleplay|bermain peran) (menjadi|sebagai|to be)/i,
];

void z; void chatJson; void llmClient; void config; void maskWithRegex; void INJECTION_PATTERNS;

export async function checkInput(question: string): Promise<InputVerdict> {
  // TODO Lab 4: regex -> moderation (opsional) -> LLM classifier. Lihat docs/labs/lab-4.md langkah 2.
  return { allowed: true, category: "aman", reason: "TODO Lab 4: guardrail belum aktif", method: "regex" };
}

export function sanitizeContext(text: string): { text: string; flagged: number } {
  // TODO Lab 4: netralkan baris yang berisi instruksi mencurigakan (indirect prompt injection)
  return { text, flagged: 0 };
}

export function checkOutput(answer: string, citations: Citation[]): OutputVerdict {
  // TODO Lab 4: masking PII, deteksi CANARY, dan validasi nomor sitasi
  return { answer, flags: [], piiMasked: 0 };
}
