/**
 * Grafik untuk jalur data nasabah (perluasan Lab 4).
 *
 * Spesifikasi grafik dibangun SERVER dari baris hasil tool (angka mentah dari database),
 * bukan dikarang model. Model tidak menyentuh angka; UI hanya menggambar spesifikasi ini.
 */

export type ChartType = "line" | "bar";

export type ChartSpec = {
  type: ChartType;
  title: string;
  xLabel: string;
  yLabel: string;
  unit: "IDR";
  /** Label sumbu X (tanggal YYYY-MM-DD, urut naik). */
  x: string[];
  series: { name: string; values: number[] }[];
};

const CHART_WORDS = /\b(chart|grafik|diagram|plot|visualisasi|visualisasikan|tren)\b/i;
const BAR_WORDS = /\b(bar|batang|kolom|histogram)\b/i;

/** Deteksi deterministik permintaan grafik. null = tidak minta grafik. */
export function detectChart(question: string): ChartType | null {
  if (!CHART_WORDS.test(question)) return null;
  return BAR_WORDS.test(question) ? "bar" : "line";
}

const day = (v: unknown) => {
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  // kolom timestamp (tanpa zona) dibaca driver sebagai waktu lokal: pakai komponen lokal juga
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Arus masuk (Kredit) dan keluar (Debit) per tanggal dari baris mentah v_transactions
 * (kolom posted_at, direction, amount). Baris dengan nominal tidak valid diabaikan.
 */
export function buildTransactionChart(rawRows: Record<string, unknown>[], type: ChartType, subject: string): ChartSpec | undefined {
  const byDay = new Map<string, { masuk: number; keluar: number }>();
  for (const r of rawRows) {
    const amount = Number(r.amount);
    if (!Number.isFinite(amount)) continue;
    const k = day(r.posted_at);
    const cur = byDay.get(k) ?? { masuk: 0, keluar: 0 };
    if (String(r.direction).toLowerCase().startsWith("k")) cur.masuk += amount;
    else cur.keluar += amount;
    byDay.set(k, cur);
  }
  if (byDay.size === 0) return undefined;
  const x = [...byDay.keys()].sort();
  return {
    type,
    title: `Transaksi per tanggal · ${subject}`,
    xLabel: "Tanggal",
    yLabel: "Nominal (Rp)",
    unit: "IDR",
    x,
    series: [
      { name: "Masuk (Kredit)", values: x.map((k) => byDay.get(k)!.masuk) },
      { name: "Keluar (Debit)", values: x.map((k) => byDay.get(k)!.keluar) },
    ],
  };
}
