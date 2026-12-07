import "dotenv/config";
import { randomUUID } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { Pool, type PoolClient } from "pg";
import { loadCardSources, type CardSource } from "./lib/chunker.ts";

type EmbeddedChunk = {
  position: number;
  content: string;
  embedding: number[];
};

const EMBED_RETRIES = 3;
const EMBED_RETRY_BASE_MS = 1000;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function positiveIntegerEnv(name: string): number {
  const raw = requireEnv(name);
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

function databaseConnectionString(): string {
  const raw = requireEnv("DATABASE_URL");
  // `pg` does not understand Prisma's `?schema=public` query parameter.
  const url = new URL(raw);
  url.searchParams.delete("schema");
  return url.toString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

// Gemini docs recommend this shape for retrieval documents, and the card title
// gives each chunk context that the chunk text alone may not contain.
function formatDocument(title: string, content: string): string {
  return `title: ${title} | text: ${content}`;
}

async function embedDocument(
  ai: GoogleGenAI,
  model: string,
  dimensions: number,
  title: string,
  content: string,
): Promise<number[]> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= EMBED_RETRIES; attempt++) {
    try {
      const response = await ai.models.embedContent({
        model,
        contents: formatDocument(title, content),
        config: {
          taskType: "RETRIEVAL_DOCUMENT",
          outputDimensionality: dimensions,
        },
      });

      const values = response.embeddings?.[0]?.values ?? [];
      if (values.length !== dimensions) {
        throw new Error(
          `Expected ${dimensions} embedding values, received ${values.length}`,
        );
      }
      return values;
    } catch (error) {
      lastError = error;
      if (attempt < EMBED_RETRIES) {
        await sleep(EMBED_RETRY_BASE_MS * 2 ** (attempt - 1));
      }
    }
  }

  const message =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Embedding failed after ${EMBED_RETRIES} attempts: ${message}`);
}

async function embedCard(
  ai: GoogleGenAI,
  model: string,
  dimensions: number,
  card: CardSource,
): Promise<EmbeddedChunk[]> {
  const embedded: EmbeddedChunk[] = [];

  for (const chunk of card.chunks) {
    console.log(
      `  embedding ${chunk.position}/${card.chunks.length} (${chunk.characterCount} chars)`,
    );
    const values = await embedDocument(
      ai,
      model,
      dimensions,
      card.title,
      chunk.content,
    );
    embedded.push({
      position: chunk.position,
      content: chunk.content,
      embedding: values,
    });
  }

  return embedded;
}

async function upsertCard(client: PoolClient, card: CardSource): Promise<void> {
  await client.query(
    `
      INSERT INTO "cards" ("id", "title", "category", "lastUpdated", "owner", "fullText")
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT ("id") DO UPDATE SET
        "title" = EXCLUDED."title",
        "category" = EXCLUDED."category",
        "lastUpdated" = EXCLUDED."lastUpdated",
        "owner" = EXCLUDED."owner",
        "fullText" = EXCLUDED."fullText"
    `,
    [
      card.id,
      card.title,
      card.category,
      card.lastUpdated,
      card.owner,
      card.fullText,
    ],
  );
}

async function saveCardChunks(
  pool: Pool,
  card: CardSource,
  chunks: EmbeddedChunk[],
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await upsertCard(client, card);

    // Make the script safe to re-run: remove this card's previous chunks before
    // inserting the freshly chunked and embedded ones.
    await client.query(`DELETE FROM "chunks" WHERE "cardId" = $1`, [card.id]);

    for (const chunk of chunks) {
      // The embedding column is pgvector's `vector` type, which Prisma cannot
      // write, so it is inserted with raw SQL and an explicit cast.
      await client.query(
        `
          INSERT INTO "chunks" ("id", "cardId", "position", "content", "embedding")
          VALUES ($1, $2, $3, $4, $5::vector)
        `,
        [
          randomUUID(),
          card.id,
          chunk.position,
          chunk.content,
          toVectorLiteral(chunk.embedding),
        ],
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function verify(pool: Pool): Promise<void> {
  const rows = await pool.query<{
    id: string;
    title: string;
    chunks: number;
    embedded: number;
  }>(`
    SELECT c."id",
           c."title",
           COUNT(ch."id")::int AS "chunks",
           COUNT(ch."embedding")::int AS "embedded"
    FROM "cards" c
    LEFT JOIN "chunks" ch ON ch."cardId" = c."id"
    GROUP BY c."id", c."title"
    ORDER BY c."id"
  `);

  const dimensions = await pool.query<{ dimensions: number }>(`
    SELECT DISTINCT vector_dims("embedding")::int AS "dimensions"
    FROM "chunks"
    WHERE "embedding" IS NOT NULL
    ORDER BY "dimensions"
  `);

  console.log("");
  console.log("Database verification:");

  let totalChunks = 0;
  let totalEmbedded = 0;
  for (const row of rows.rows) {
    totalChunks += row.chunks;
    totalEmbedded += row.embedded;
    console.log(
      `  ${row.id}: ${row.chunks} chunk(s), ${row.embedded} with embedding`,
    );
  }

  console.log(`  cards: ${rows.rowCount ?? rows.rows.length}`);
  console.log(`  chunks: ${totalChunks}`);
  console.log(`  chunks with embedding: ${totalEmbedded}`);
  console.log(
    `  embedding dimensions: ${dimensions.rows.map((r) => r.dimensions).join(", ") || "none"}`,
  );

  if (totalEmbedded !== totalChunks) {
    throw new Error("Some chunks are missing embeddings");
  }
}

async function main(): Promise<void> {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const model = requireEnv("GEMINI_EMBEDDING_MODEL");
  const dimensions = positiveIntegerEnv("EMBEDDING_DIMENSIONS");

  console.log("Loading knowledge cards...");
  const cards = await loadCardSources();
  const totalChunks = cards.reduce((sum, card) => sum + card.chunks.length, 0);

  console.log(`  cards: ${cards.length}`);
  console.log(`  chunks: ${totalChunks}`);
  for (const card of cards) {
    console.log(`  ${card.id}: ${card.chunks.length} chunk(s)`);
  }
  console.log("");

  const ai = new GoogleGenAI({ apiKey });
  const pool = new Pool({ connectionString: databaseConnectionString() });

  try {
    for (const card of cards) {
      console.log(`Processing ${card.id} - ${card.title}`);
      const embedded = await embedCard(ai, model, dimensions, card);
      await saveCardChunks(pool, card, embedded);
      console.log(`  saved ${embedded.length} chunk(s)`);
      console.log("");
    }

    await verify(pool);
    console.log("");
    console.log("Ingestion complete.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(message);
  process.exit(1);
});
