import { Router } from "express";
import bcrypt from "bcryptjs";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, ROLES, users } from "@rag/shared/db";
import { requireRole, verifyToken } from "../../lib/auth";
import { HttpError } from "../../lib/http";

/** User management (starter code). Semua endpoint hanya untuk admin. */
export const userRoutes = Router();
userRoutes.use(verifyToken, requireRole("admin"));

const publicColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  status: users.status,
  createdAt: users.createdAt,
};

const createSchema = z.object({
  email: z.string().email(),
  name: z.string().min(3),
  password: z.string().min(8),
  role: z.enum(ROLES).default("user"),
});
const updateSchema = z.object({
  name: z.string().min(3).optional(),
  password: z.string().min(8).optional(),
  role: z.enum(ROLES).optional(),
  status: z.boolean().optional(),
});

userRoutes.get("/", async (_req, res) => {
  res.json(await db.select(publicColumns).from(users).orderBy(desc(users.createdAt)));
});

userRoutes.post("/", async (req, res) => {
  const body = createSchema.parse(req.body);
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email.toLowerCase()));
  if (exists) throw new HttpError(409, "Email sudah terdaftar");
  const [user] = await db
    .insert(users)
    .values({ ...body, email: body.email.toLowerCase(), password: await bcrypt.hash(body.password, 10) })
    .returning(publicColumns);
  res.status(201).json(user);
});

userRoutes.patch("/:id", async (req, res) => {
  const body = updateSchema.parse(req.body);
  const values: Partial<typeof users.$inferInsert> = { ...body, updatedAt: new Date() };
  if (body.password) values.password = await bcrypt.hash(body.password, 10);
  const [user] = await db.update(users).set(values).where(eq(users.id, String(req.params.id))).returning(publicColumns);
  if (!user) throw new HttpError(404, "User tidak ditemukan");
  res.json(user);
});

userRoutes.delete("/:id", async (req, res) => {
  if (String(req.params.id) === req.user!.id) throw new HttpError(400, "Tidak bisa menghapus akun sendiri");
  await db.delete(users).where(eq(users.id, String(req.params.id)));
  res.status(204).end();
});
