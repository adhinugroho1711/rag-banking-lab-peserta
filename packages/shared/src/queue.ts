import PgBoss from "pg-boss";
import { config } from "./config";

/** Nama antrean job ingestion. Payload: { documentId } */
export const INGEST_QUEUE = "ingest-document";
export type IngestPayload = { documentId: string };

let boss: PgBoss | null = null;

/** pg-boss memakai PostgreSQL yang sama (schema "pgboss"), tanpa Redis. */
export async function getBoss(): Promise<PgBoss> {
  if (boss) return boss;
  boss = new PgBoss({ connectionString: config.DATABASE_URL });
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();
  await boss.createQueue(INGEST_QUEUE, { name: INGEST_QUEUE, retryLimit: 2, retryDelay: 10, retryBackoff: true });
  return boss;
}

export async function enqueueIngest(documentId: string) {
  const b = await getBoss();
  return b.send(INGEST_QUEUE, { documentId } satisfies IngestPayload);
}
