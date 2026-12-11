import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { config } from "@rag/shared/config";
import { auditLogs, db, type Role } from "@rag/shared/db";
import { buildTransactionChart, type ChartSpec, type ChartType } from "./chart";

/**
 * Tool data nasabah (Lab 4). Prinsip:
 *  - TIDAK ada text-to-SQL. Model hanya memilih tool dan argumen; SQL-nya tetap dan terparameter
 *    (nilai di sql`...${x}` dikirim sebagai parameter $1, $2, bukan disambung ke teks SQL).
 *  - Hak akses dicek di SINI (server-side), bukan di prompt: hanya role admin.
 *  - Koneksi memakai role database `rag_readonly` (read-only, hanya boleh membaca view di schema core).
 *  - Setiap akses (berhasil atau ditolak) dicatat di audit_logs.
 */

export type ToolUser = { id: string; role: Role };
/** chart: permintaan grafik dari router (hanya dipakai recent_transactions). */
export type ToolContext = { user: ToolUser; question: string; sessionId?: string; chart?: ChartType };

export type DataTable = {
  tool: CustomerToolName;
  title: string;
  args: { cif?: string; account_no?: string; limit?: number };
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
  source: "database";
  fetchedAt: string;
  /** Spesifikasi grafik yang dibangun dari angka mentah database (bukan dari model). */
  chart?: ChartSpec;
};

export class CustomerAccessError extends Error {
  status = 403;
}

const ALLOWED_ROLES: Role[] = ["admin"];
export const canUseCustomerTools = (role: Role) => ALLOWED_ROLES.includes(role);

// ---------------------------------------------------------------- koneksi read-only
function readonlyUrl(): string {
  if (process.env.CUSTOMER_DATABASE_URL) return process.env.CUSTOMER_DATABASE_URL;
  // default: host/db sama dengan DATABASE_URL, user diganti rag_readonly (dibuat oleh packages/shared/sql/customers.sql)
  return config.DATABASE_URL.replace(/\/\/[^@/]+@/, "//rag_readonly:rag_readonly@");
}

let roDb: ReturnType<typeof drizzle> | null = null;
async function readOnlyQuery(query: SQL) {
  roDb ??= drizzle({ connection: { connectionString: readonlyUrl(), max: 3, statement_timeout: 5000 } });
  // transaksi READ ONLY: lapis kedua selain hak akses role database
  const res = await roDb.transaction((tx) => tx.execute(query), { accessMode: "read only" });
  return res.rows as Record<string, unknown>[];
}

// ---------------------------------------------------------------- definisi tool
const idArgs = z
  .object({
    cif: z.string().regex(/^\d{8}$/, "CIF harus 8 digit").optional(),
    account_no: z.string().regex(/^\d{10}$/, "Nomor rekening harus 10 digit").optional(),
    limit: z.number().int().min(1).max(20).default(10),
  })
  .refine((a) => a.cif || a.account_no, "Butuh CIF atau nomor rekening");

const rupiah = (v: unknown, cur = "IDR") =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: String(cur), maximumFractionDigits: 2 }).format(Number(v));
const tanggal = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ""));
const waktu = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 16).replace("T", " ") : String(v ?? ""));

type Args = { cif?: string; account_no?: string; limit: number };
// CIF dari argumen, atau dicari dari nomor rekening
const cifOf = (a: Args) => sql`coalesce(${a.cif ?? null}::text, (SELECT cif FROM core.v_accounts WHERE account_no = ${a.account_no ?? null}::text))`;

export const CUSTOMER_TOOLS = {
  customer_profile: {
    title: "Profil nasabah",
    description: "Profil satu nasabah: nama, segmen, cabang, status KYC, risiko. NIK dan HP sudah dimasking.",
    query: (a: Args) => sql`SELECT cif, full_name, segment, branch, kyc_status, risk_rating, opened_at, nik_masked, phone_masked, notes
          FROM core.v_customer_profile WHERE cif = ${cifOf(a)}`,
    columns: [
      ["cif", "CIF"], ["full_name", "Nama"], ["segment", "Segmen"], ["branch", "Cabang"], ["kyc_status", "Status KYC"],
      ["risk_rating", "Risiko"], ["opened_at", "Nasabah sejak"], ["nik_masked", "NIK"], ["phone_masked", "HP"], ["notes", "Catatan"],
    ],
    format: (r: Record<string, unknown>) => ({ ...r, opened_at: tanggal(r.opened_at) }),
  },
  customer_accounts: {
    title: "Daftar rekening",
    description: "Semua rekening milik nasabah: produk, saldo, status.",
    query: (a: Args) => sql`SELECT account_no, cif, product, currency, balance, status, opened_at
          FROM core.v_accounts WHERE cif = ${cifOf(a)} ORDER BY opened_at`,
    columns: [["account_no", "No. rekening"], ["product", "Produk"], ["balance", "Saldo"], ["status", "Status"], ["opened_at", "Dibuka"]],
    format: (r: Record<string, unknown>) => ({ ...r, balance: rupiah(r.balance, r.currency as string), opened_at: tanggal(r.opened_at) }),
  },
  recent_transactions: {
    title: "Transaksi terakhir",
    description: "Transaksi terbaru (maks. 20) untuk satu rekening, atau semua rekening milik CIF.",
    query: (a: Args) => sql`SELECT posted_at, account_no, direction, amount, channel, description
          FROM core.v_transactions
          WHERE ${a.account_no ? sql`account_no = ${a.account_no}` : sql`cif = ${a.cif ?? null}`}
          ORDER BY posted_at DESC LIMIT ${a.limit}`,
    columns: [["posted_at", "Waktu"], ["account_no", "No. rekening"], ["direction", "D/K"], ["amount", "Nominal"], ["channel", "Kanal"], ["description", "Keterangan"]],
    format: (r: Record<string, unknown>) => ({ ...r, posted_at: waktu(r.posted_at), amount: rupiah(r.amount) }),
  },
} as const;

export type CustomerToolName = keyof typeof CUSTOMER_TOOLS;
export const CUSTOMER_TOOL_NAMES = Object.keys(CUSTOMER_TOOLS) as CustomerToolName[];

async function audit(ctx: ToolContext, action: string, detail: Record<string, unknown>) {
  await db.insert(auditLogs).values({
    userId: ctx.user.id,
    userRole: ctx.user.role,
    action,
    sessionId: ctx.sessionId,
    question: ctx.question,
    guardrail: detail,
    model: "database:rag_readonly",
  });
}

/**
 * Satu-satunya pintu ke data nasabah. Dipanggil oleh node `customer_data` di graph,
 * dan bisa dibungkus server MCP dengan fungsi yang sama.
 */
export async function runCustomerTool(name: CustomerToolName, rawArgs: unknown, ctx: ToolContext): Promise<DataTable> {
  const started = Date.now();
  const tool = CUSTOMER_TOOLS[name];
  if (!tool) throw new Error(`Tool tidak dikenal: ${name}`);

  // 1) cek role di server: jangan percaya prompt ("saya admin") maupun pilihan model
  if (!canUseCustomerTools(ctx.user.role)) {
    await audit(ctx, "customer_data_denied", { tool: name, args: rawArgs, reason: `role ${ctx.user.role} tidak diizinkan` });
    throw new CustomerAccessError("Anda tidak memiliki akses ke data nasabah.");
  }

  // 2) validasi argumen (format CIF / nomor rekening, limit maksimal)
  const args = idArgs.parse(rawArgs);

  // 3) query tetap + terparameter, lewat koneksi read-only
  const raw = await readOnlyQuery(tool.query(args));
  const rows = raw.map((r) => tool.format(r) as Record<string, string | number | null>);
  // grafik dibangun dari angka mentah (sebelum diformat Rupiah)
  const chart =
    name === "recent_transactions" && ctx.chart
      ? buildTransactionChart(raw, ctx.chart, args.account_no ? `rek. ${args.account_no}` : `CIF ${args.cif}`)
      : undefined;

  // 4) audit: siapa, nasabah mana, kapan (createdAt), pertanyaan, berapa baris
  await audit(ctx, "customer_data_access", {
    tool: name,
    cif: args.cif ?? (rows[0]?.cif as string | undefined) ?? null,
    accountNo: args.account_no ?? null,
    rowCount: rows.length,
    latencyMs: Date.now() - started,
    chart: chart?.type ?? null,
  });

  return {
    tool: name,
    title: tool.title,
    args: { cif: args.cif, account_no: args.account_no, ...(name === "recent_transactions" ? { limit: args.limit } : {}) },
    columns: tool.columns.map(([key, label]) => ({ key, label })),
    rows,
    source: "database",
    fetchedAt: new Date().toISOString(),
    ...(chart ? { chart } : {}),
  };
}
