/** Cetak JWT untuk user tertentu (dipakai promptfoo). bun run --silent token admin@bank.local */
import jwt from "jsonwebtoken";
import { config } from "../packages/shared/src/config";
import { db, eq, pool, users } from "../packages/shared/src/db";

const email = process.argv[2] ?? "admin@bank.local";
const [u] = await db.select().from(users).where(eq(users.email, email));
if (!u) throw new Error(`User ${email} tidak ditemukan`);
console.log(jwt.sign({ sub: u.id, email: u.email, role: u.role }, config.JWT_SECRET, { expiresIn: "12h" }));
await pool.end();
