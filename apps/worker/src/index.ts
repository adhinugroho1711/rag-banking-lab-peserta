import { config } from "@rag/shared/config";
import { modelInfo } from "@rag/shared/ai";
import { getBoss, INGEST_QUEUE, type IngestPayload } from "@rag/shared/queue";
import { runPipeline } from "./pipeline";

/** Worker pipeline: mengambil job dari antrean pg-boss lalu menjalankan runPipeline(). */
const boss = await getBoss();
console.log(`Worker siap. Antrean: ${INGEST_QUEUE}. Embedding: ${modelInfo.embedding.model}. Graph: ${config.GRAPH_ENABLED}`);

await boss.work<IngestPayload>(INGEST_QUEUE, { batchSize: 1, pollingIntervalSeconds: 1 }, async ([job]) => {
  if (!job) return;
  console.log(`[worker] job ${job.id} dokumen ${job.data.documentId}`);
  await runPipeline(job.data.documentId);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    console.log("Worker berhenti...");
    await boss.stop({ graceful: true, timeout: 10_000 });
    process.exit(0);
  });
}
