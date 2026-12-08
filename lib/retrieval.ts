import { GoogleGenAI } from "@google/genai";
import pg from "pg";

const { Pool } = pg;

export type RetrievedChunk = {
  cardId: string;
  cardTitle: string;
  chunkText: string;
  distance: number;
};

type Queryable = Pick<pg.Pool, "query">;

let pool: pg.Pool | undefined;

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
  // node-postgres does not understand Prisma's `?schema=public` query parameter.
  const url = new URL(raw);
  url.searchParams.delete("schema");
  return url.toString();
}

function getPool(): pg.Pool {
  if (!pool) {
    pool = new Pool({ connectionString: databaseConnectionString() });
  }
  return pool;
}

function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

async function embedSearchQuery(question: string): Promise<number[]> {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const model = requireEnv("GEMINI_EMBEDDING_MODEL");
  const dimensions = positiveIntegerEnv("EMBEDDING_DIMENSIONS");

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.embedContent({
    model,
    contents: question,
    config: {
      taskType: "RETRIEVAL_QUERY",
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
}

/**
 * Embeds the question as a search query and returns the closest stored chunks.
 * Uses cosine distance (`<=>`), so smaller distance means a closer match.
 */
export async function retrieveRelevantChunks(
  question: string,
  options: { limit?: number; db?: Queryable } = {},
): Promise<RetrievedChunk[]> {
  const trimmed = question.trim();
  if (!trimmed) {
    throw new Error("Question must not be empty");
  }

  const limit = options.limit ?? 2;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(`limit must be a positive integer, got "${limit}"`);
  }

  const embedding = await embedSearchQuery(trimmed);
  const db = options.db ?? getPool();

  const result = await db.query<RetrievedChunk>(
    `
      SELECT
        c."id" AS "cardId",
        c."title" AS "cardTitle",
        ch."content" AS "chunkText",
        (ch."embedding" <=> $1::vector)::float8 AS "distance"
      FROM "chunks" ch
      INNER JOIN "cards" c ON c."id" = ch."cardId"
      WHERE ch."embedding" IS NOT NULL
      ORDER BY ch."embedding" <=> $1::vector
      LIMIT $2
    `,
    [toVectorLiteral(embedding), limit],
  );

  return result.rows.map((row) => ({
    cardId: row.cardId,
    cardTitle: row.cardTitle,
    chunkText: row.chunkText,
    distance: Number(row.distance),
  }));
}

export async function closeRetrievalPool(): Promise<void> {
  if (pool) {
    const current = pool;
    pool = undefined;
    await current.end();
  }
}
