import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/** Error handler terpusat. Express 5 meneruskan error dari handler async secara otomatis. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, message: err.message, details: err.details });
  }
  if (err instanceof ZodError) {
    return res.status(422).json({ success: false, message: "Validasi gagal", details: err.issues });
  }
  const message = err instanceof Error ? err.message : String(err);
  const isTodo = message.startsWith("TODO Lab");
  if (isTodo) console.warn(`[api] ${message}`);
  else console.error("[api]", err);
  const status = isTodo ? 501 : 500;
  res.status(status).json({ success: false, message });
}
