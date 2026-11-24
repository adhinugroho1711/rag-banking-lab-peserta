import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { CallbackHandler } from "langfuse-langchain";
import { config } from "@rag/shared/config";

/**
 * Tracing Langfuse (Lab 5). Aktif hanya jika LANGFUSE_PUBLIC_KEY dan LANGFUSE_SECRET_KEY diisi.
 * Setiap request chat menjadi satu trace: node LangGraph, prompt, token, dan biaya.
 */
export function tracingCallbacks(meta: { userId: string; sessionId: string; role: string }): BaseCallbackHandler[] {
  if (!config.LANGFUSE_PUBLIC_KEY || !config.LANGFUSE_SECRET_KEY) return [];
  return [
    new CallbackHandler({
      baseUrl: config.LANGFUSE_HOST,
      publicKey: config.LANGFUSE_PUBLIC_KEY,
      secretKey: config.LANGFUSE_SECRET_KEY,
      userId: meta.userId,
      sessionId: meta.sessionId,
      tags: [`role:${meta.role}`, `model:${config.LLM_MODEL}`],
    }) as unknown as BaseCallbackHandler,
  ];
}
