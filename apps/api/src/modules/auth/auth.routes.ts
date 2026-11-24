import { Router } from "express";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, users } from "@rag/shared/db";
import { signToken, verifyToken } from "../../lib/auth";

export const authRoutes = Router();

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

authRoutes.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ success: false, message: "Email atau password salah" });
  }
  if (!user.status) return res.status(403).json({ success: false, message: "Akun tidak aktif" });

  const authUser = { id: user.id, email: user.email, name: user.name, role: user.role };
  res.json({ success: true, token: signToken(authUser), user: authUser });
});

authRoutes.get("/me", verifyToken, (req, res) => {
  res.json({ success: true, user: req.user });
});
