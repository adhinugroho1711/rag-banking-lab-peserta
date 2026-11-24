import bcrypt from "bcryptjs";
import { db, pool, users } from "./db";

/** Membuat 3 akun contoh: admin, editor, user. Password semuanya: Rahasia123! */
const accounts = [
  { email: "admin@bank.local", name: "Admin Bank", role: "admin" as const },
  { email: "editor@bank.local", name: "Editor Dokumen", role: "editor" as const },
  { email: "user@bank.local", name: "Staf Cabang", role: "user" as const },
];

const password = await bcrypt.hash("Rahasia123!", 10);
for (const a of accounts) {
  await db
    .insert(users)
    .values({ ...a, password })
    .onConflictDoNothing({ target: users.email });
  console.log(`seed: ${a.role.padEnd(6)} ${a.email} / Rahasia123!`);
}
await pool.end();
