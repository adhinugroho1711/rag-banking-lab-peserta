import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { modelInfo } from "@rag/shared/ai";
import { errorHandler } from "./lib/http";
import { openapi } from "./openapi";
import { authRoutes } from "./modules/auth/auth.routes";
import { userRoutes } from "./modules/users/users.routes";
import { llmRoutes } from "./modules/llm/llm.routes";
import { documentRoutes } from "./modules/documents/documents.routes";
import { searchRoutes } from "./modules/search/search.routes";
import { chatRoutes } from "./modules/chat/chat.routes";
import { auditRoutes } from "./modules/audit/audit.routes";
import { evalRoutes } from "./modules/eval/eval.routes";

export const app = express();
app.set("trust proxy", 1);
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => res.json({ name: "rag-banking-lab api", status: "ok", models: modelInfo }));
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openapi));

// Rate limiting: batasi pemakaian LLM per IP (mencegah biaya membengkak / LLM10 Unbounded Consumption)
app.use("/api/chat", rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false }));
app.use("/api/llm", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false }));

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/llm", llmRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/eval", evalRoutes);

app.use(errorHandler);
