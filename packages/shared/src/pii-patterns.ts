/**
 * Pola PII format Indonesia. Dipakai di dua tempat:
 *  - worker (Lab 2): sebagai ad-hoc recognizer Presidio dan fallback jika Presidio tidak jalan
 *  - API (Lab 4): pengecekan ulang jawaban chatbot sebelum dikirim ke user
 */
export type PiiPattern = {
  entity: string;
  regex: RegExp;
  score: number;
  context: string[];
  /** Jika diisi, hanya grup tangkapan ini yang dimasking (label seperti "Nama:" dipertahankan). */
  group?: number;
};

export const PII_PATTERNS: PiiPattern[] = [
  // NIK: 16 digit, diawali kode provinsi 11-94
  { entity: "ID_NIK", regex: /\b(1[1-9]|[2-8]\d|9[1-4])\d{14}\b/g, score: 0.85, context: ["nik", "ktp", "kependudukan"] },
  // NPWP: 15/16 digit, sering ditulis 12.345.678.9-012.345
  { entity: "ID_NPWP", regex: /\b\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}\b/g, score: 0.9, context: ["npwp", "pajak"] },
  // Nomor HP Indonesia: 08xx atau +628xx, 10-13 digit, boleh dipisah spasi/strip
  { entity: "ID_PHONE", regex: /(?:\+62|\b0)8\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,5}\b/g, score: 0.75, context: ["hp", "telepon", "telp", "ponsel", "whatsapp", "wa"] },
  // Nomor rekening: 10-13 digit, boleh dipisah strip/spasi (diperkuat kata konteks)
  { entity: "ID_BANK_ACCOUNT", regex: /\b\d{3}[-\s]?\d{3,4}[-\s]?\d{3,6}\b/g, score: 0.5, context: ["rekening", "rek", "no. rek", "account"] },
  { entity: "EMAIL_ADDRESS", regex: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, score: 0.9, context: [] },
  // Nama orang setelah label/sapaan, mis. "Nama lengkap Budi Santoso", "nasabah Siti Rahmawati", "Bapak Andi Wijaya".
  // NER bahasa Inggris (PERSON di Presidio) banyak salah pada teks Bahasa Indonesia, jadi dipakai pola berbasis label.
  {
    entity: "PERSON",
    regex: /\b(?:[Nn]ama(?: [Ll]engkap)?|[Nn]asabah|[Aa]tas nama|Bapak|Ibu|Sdr\.?|Sdri\.?)\s*:?\s+((?!Bank\b|Nusantara\b|Prioritas\b)[A-Z][a-z]+(?: [A-Z][a-z]+){1,3})/g,
    score: 0.7,
    context: [],
    group: 1,
  },
];

/** Masking sederhana berbasis regex. Mengembalikan teks baru dan jumlah per entitas. */
export function maskWithRegex(text: string, opts: { requireContextFor?: string[] } = {}) {
  const counts: Record<string, number> = {};
  const needContext = new Set(opts.requireContextFor ?? ["ID_BANK_ACCOUNT"]);
  let out = text;
  for (const p of PII_PATTERNS) {
    out = out.replace(p.regex, (match: string, ...rest: unknown[]) => {
      const offset = rest.find((x) => typeof x === "number") as number;
      if (needContext.has(p.entity)) {
        const window = out.slice(Math.max(0, offset - 40), offset).toLowerCase();
        if (!p.context.some((c) => window.includes(c))) return match;
      }
      if (/^<[A-Z_]+>$/.test(match)) return match;
      counts[p.entity] = (counts[p.entity] ?? 0) + 1;
      if (p.group) {
        const captured = rest[p.group - 1] as string;
        return match.slice(0, match.lastIndexOf(captured)) + `<${p.entity}>`;
      }
      return `<${p.entity}>`;
    });
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { text: out, counts, total };
}
