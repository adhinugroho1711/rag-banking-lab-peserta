import { z } from "zod";
import { localJson } from "./local-llm";
import type { CustomerToolName } from "./tools";
import { detectChart, type ChartType } from "./chart";

/**
 * Router RAG vs database (Lab 4): ATURAN dulu, LLM lokal hanya untuk kasus yang ambigu.
 * Model 7-8B sering keliru memilih tool atau menyalin angka; aturan deterministik untuk
 * CIF/nomor rekening jauh lebih andal, dan bisa diuji (scripts/router-eval.ts, Lab 5).
 */

export type Source = "dokumen" | "database" | "gabungan";
export type CustomerIntent = {
  cif?: string;
  accountNo?: string;
  /** Ada CIF atau nomor rekening (di pertanyaan, atau di riwayat untuk pertanyaan lanjutan). */
  hasIdentifier: boolean;
  /** Menyebut nasabah + kata data (profil, rekening, saldo, transaksi...) tanpa identitas. */
  mentionsCustomer: boolean;
};
export type CustomerRoute = {
  source: Source | "minta_identitas";
  tools: CustomerToolName[];
  cif?: string;
  accountNo?: string;
  /** Pertanyaan untuk pencarian dokumen (identitas nasabah dibuang). */
  docQuestion: string;
  method: "aturan" | "llm";
  reason: string;
  /** Permintaan grafik ("buatkan line chart transaksi rekening ..."). */
  chart?: ChartType;
};

const CIF_RE = /\b(?:cif|nasabah)\D{0,12}?(\d{8})\b/i;
const ACCOUNT_RE = /\b([1-9]\d{9})\b/;
// "(nya)?": pertanyaan lanjutan seperti "kalau transaksinya?"
const DATA_WORDS = /\b(profil|data|rekening|saldo|mutasi|transaksi|kyc|segmen|risiko|deposito|giro)(nya)?\b/i;
const CUSTOMER_WORDS = /\b(nasabah|cif)\b/i;
const DOC_WORDS = /\b(syarat|ketentuan|prosedur|sop|kebijakan|aturan|regulasi|wajib|boleh|sesuai|seharusnya|langkah|bagaimana|limit|batas)\b/i;

function findIds(text: string) {
  return { cif: text.match(CIF_RE)?.[1], accountNo: text.match(ACCOUNT_RE)?.[1] };
}

/** Deteksi deterministik (tanpa LLM) apakah pertanyaan menyentuh data nasabah. */
export function detectCustomerIntent(question: string, history: { role: string; content: string }[] = []): CustomerIntent {
  let ids = findIds(question);
  // pertanyaan lanjutan ("kalau transaksinya?") memakai identitas dari pertanyaan user sebelumnya
  const isFollowUp = /^(kalau|kalo|lalu|terus|bagaimana dengan|dan)\b/i.test(question.trim()) || /\b\w+nya\b/i.test(question);
  if (!ids.cif && !ids.accountNo && isFollowUp && DATA_WORDS.test(question)) {
    const lastUser = [...history].reverse().find((m) => m.role === "user" && (CIF_RE.test(m.content) || ACCOUNT_RE.test(m.content)));
    if (lastUser) ids = findIds(lastUser.content);
  }
  const hasIdentifier = !!(ids.cif || ids.accountNo);
  return { ...ids, hasIdentifier, mentionsCustomer: CUSTOMER_WORDS.test(question) && DATA_WORDS.test(question) };
}

/** Pilih tool dari kata kunci. Tanpa kata kunci khusus: profil + rekening. */
export function pickTools(question: string): CustomerToolName[] {
  const tools: CustomerToolName[] = [];
  if (/\b(profil|kyc|segmen|risiko|cabang|data diri|nama)(nya)?\b/i.test(question)) tools.push("customer_profile");
  if (/\b(rekening|saldo|deposito|giro|tabungan|produk)(nya)?\b/i.test(question)) tools.push("customer_accounts");
  if (/\b(transaksi|mutasi|riwayat)(nya)?\b/i.test(question)) tools.push("recent_transactions");
  return tools.length ? tools : ["customer_profile", "customer_accounts"];
}

function stripIds(question: string) {
  return question.replace(/\b(cif|nasabah)\D{0,12}?\d{8}\b/gi, "nasabah").replace(ACCOUNT_RE, "").replace(/\s+/g, " ").trim();
}

const llmSchema = z.object({
  source: z.enum(["dokumen", "database", "gabungan"]),
  reason: z.string(),
});

const ROUTER_PROMPT =
  "Anda adalah router chatbot internal bank. Pilih sumber jawaban:\n" +
  '- "dokumen": pertanyaan tentang SOP, kebijakan, produk, atau prosedur secara umum\n' +
  '- "database": meminta data nasabah TERTENTU (profil, rekening, saldo, transaksi)\n' +
  '- "gabungan": butuh data nasabah tertentu DAN aturan dari dokumen (mis. "apakah transaksi nasabah X sesuai limit di SOP?")\n' +
  'Balas JSON {"source": ..., "reason": "..."} singkat.';

/** Hanya dipanggil untuk role admin (tool data nasabah hanya terdaftar di graph admin). */
export async function routeCustomerQuestion(question: string, intent: CustomerIntent): Promise<CustomerRoute> {
  const base = { cif: intent.cif, accountNo: intent.accountNo, docQuestion: stripIds(question) };

  // 1) Aturan: ada CIF / nomor rekening
  if (intent.hasIdentifier) {
    const source: Source = DOC_WORDS.test(question) ? "gabungan" : "database";
    // permintaan grafik: data transaksi selalu diambil, grafik dibangun server dari angka database
    const chart = detectChart(question);
    let tools = pickTools(question);
    if (chart) {
      // "rekening 3301..." pada permintaan grafik hanya identitas, bukan permintaan daftar rekening
      if (!/\b(saldo|produk|profil)(nya)?\b/i.test(question)) tools = tools.filter((t) => t !== "customer_accounts");
      if (!tools.includes("recent_transactions")) tools.push("recent_transactions");
    }
    const reason = `identitas nasabah ditemukan; ${source === "gabungan" ? "ada kata aturan/prosedur" : "permintaan data"}${chart ? `; grafik ${chart}` : ""}`;
    return { ...base, source, tools, method: "aturan", reason, ...(chart ? { chart } : {}) };
  }

  // 2) Tidak menyebut nasabah (run lokal karena riwayat berisi data nasabah): pertanyaan dokumen biasa
  if (!intent.mentionsCustomer) {
    return { ...base, source: "dokumen", tools: [], method: "aturan", reason: "tidak menyebut nasabah; riwayat berisi data nasabah sehingga tetap model lokal" };
  }

  // 3) Ambigu (menyebut nasabah tanpa identitas): LLM LOKAL memutuskan
  const { data } = await localJson(
    [
      { role: "system", content: ROUTER_PROMPT },
      { role: "user", content: question },
    ],
    llmSchema,
    "customer_router",
  );
  if (data.source === "dokumen") return { ...base, source: "dokumen", tools: [], method: "llm", reason: data.reason };
  // butuh data nasabah tetapi tidak ada identitas: minta CIF / nomor rekening (tidak ada pencarian nama)
  return { ...base, source: "minta_identitas", tools: [], method: "llm", reason: data.reason };
}
