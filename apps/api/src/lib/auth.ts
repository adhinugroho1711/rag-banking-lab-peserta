import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { config } from "@rag/shared/config";
import { db, users, type Role } from "@rag/shared/db";

export type AuthUser = { id: string; email: string; name: string; role: Role };

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, config.JWT_SECRET, { expiresIn: "8h" });
}

/** Memeriksa header Authorization: Bearer <token> (diadaptasi dari create-kelaskoding-api). */
export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? (typeof req.query.token === "string" ? `Bearer ${req.query.token}` : "");
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return res.status(401).json({ success: false, message: "Unauthorized" });

  try {
    const payload = jwt.verify(token, config.JWT_SECRET) as { sub: string };
    const [user] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
    if (!user) return res.status(401).json({ success: false, message: "Unauthorized" });
    if (!user.status) return res.status(403).json({ success: false, message: "Akun tidak aktif" });
    req.user = { id: user.id, email: user.email, name: user.name, role: user.role };
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Token tidak valid" });
  }
}

/**
 * Middleware otorisasi berbasis role. Contoh: router.get("/", verifyToken, requireRole("admin"), handler)
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ success: false, message: "Unauthorized" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: `Hanya untuk role: ${roles.join(", ")}` });
    }
    next();
  };
}
