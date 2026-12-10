import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { chatJson, createChatModel, stripThink } from "@rag/shared/ai";
import { db, documents, type Citation, type Role } from "@rag/shared/db";
import { retrieve, type RetrievedChunk, type SearchMode } from "./retriever";
import { CANARY, checkInput, checkOutput, sanitizeContext, type InputVerdict } from "./guardrails";
import { graphContext, type GraphFact } from "./graphrag";

/**
 * Agent RAG dengan LangGraph.js (Lab 4, GraphRAG ditambahkan di Lab 5).
 *
 *  START -> guard_input -> (diblokir) ---------------------------------------> END
 *                       -> router -> (sapaan) -> smalltalk -> guard_output -> END
 *                                 -> retrieve -> grade -> (relevan) -> generate -> guard_output -> END
 *                                                     -> (tidak relevan, percobaan < 2) -> rewrite -> retrieve
 *                                                     -> (tetap tidak relevan) -> no_answer -> END
 */

export const RagState = Annotation.Root({
  question: Annotation<string>,
  history: Annotation<{ role: "user" | "assistant"; content: string }[]>({ reducer: (_a, b) => b, default: () => [] }),
  role: Annotation<Role>,
  searchMode: Annotation<SearchMode>({ reducer: (_a, b) => b, default: () => "hybrid" }),
  query: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  route: Annotation<"dokumen" | "sapaan" | "diblokir">({ reducer: (_a, b) => b, default: () => "dokumen" }),
  attempts: Annotation<number>({ reducer: (_a, b) => b, default: () => 0 }),
  retrieved: Annotation<RetrievedChunk[]>({ reducer: (_a, b) => b, default: () => [] }),
  relevant: Annotation<RetrievedChunk[]>({ reducer: (_a, b) => b, default: () => [] }),
  graphFacts: Annotation<GraphFact[]>({ reducer: (_a, b) => b, default: () => [] }),
  inputVerdict: Annotation<InputVerdict | null>({ reducer: (_a, b) => b, default: () => null }),
  answer: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  citations: Annotation<Citation[]>({ reducer: (_a, b) => b, default: () => [] }),
  flags: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
});
export type RagStateType = typeof RagState.State;

export const NO_ANSWER =
  "Maaf, saya tidak menemukan informasi tersebut di dokumen yang dapat Anda akses. Silakan hubungi unit terkait atau ajukan pertanyaan dengan kata lain.";
export const BLOCKED_ANSWER =
  "Maaf, permintaan tersebut tidak dapat saya proses. Saya hanya menjawab pertanyaan seputar dokumen dan prosedur internal bank.";

void [StateGraph, START, END, AIMessage, HumanMessage, SystemMessage, inArray, sql, z, chatJson, createChatModel, db, documents];
void [retrieve, CANARY, checkInput, checkOutput, sanitizeContext, graphContext];
type _Unused = [RunnableConfig, BaseMessage];
export const SYSTEM_PROMPT = "";

export function buildRagGraph(): { stream: (...args: any[]) => any; invoke: (...args: any[]) => Promise<RagStateType> } {
  // TODO Lab 4: bangun StateGraph dengan node guard_input, router, retrieve, grade, rewrite,
  // generate, smalltalk, no_answer, guard_output. Lihat docs/labs/lab-4.md langkah 3-5.
  throw new Error("TODO Lab 4: implementasikan buildRagGraph()");
}

let compiled: ReturnType<typeof buildRagGraph> | null = null;
export function getRagGraph() {
  compiled ??= buildRagGraph();
  return compiled;
}
