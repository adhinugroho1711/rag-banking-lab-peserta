import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { CallbackHandler } from "langfuse-langchain";
import { config } from "@rag/shared/config";

/**
 * Tracing Langfuse (Lab 5). Aktif hanya jika LANGFUSE_PUBLIC_KEY dan LANGFUSE_SECRET_KEY diisi.
 * Setiap request chat menjadi satu trace: node LangGraph, prompt, token, dan biaya.
 */
export function tracingCallbacks(meta: { userId: string; sessionId: string; role: string }): BaseCallbackHandler[] {
  // TODO Lab 5: kembalikan [new CallbackHandler({...})] dari langfuse-langchain jika key Langfuse diisi.
  void CallbackHandler; void config; void meta;
  return [];
}
