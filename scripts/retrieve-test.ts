import "dotenv/config";
import { closeRetrievalPool, retrieveRelevantChunks } from "../lib/retrieval.ts";

const QUESTIONS = [
  "Can I drink with a straw after my tooth is removed?",
  "Are you open on saturdays?",
  "Why do my gums bleed after my tooth is removed?",
] as const;

function preview(text: string, maxLength = 220): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength - 1)}…`;
}

async function main(): Promise<void> {
  for (const [index, question] of QUESTIONS.entries()) {
    console.log(`Question ${index + 1}: ${question}`);

    const chunks = await retrieveRelevantChunks(question);
    if (chunks.length === 0) {
      console.log("  No chunks returned.");
      console.log("");
      continue;
    }

    chunks.forEach((chunk, rank) => {
      console.log(
        `  ${rank + 1}. ${chunk.cardId} | ${chunk.cardTitle} | distance=${chunk.distance.toFixed(6)}`,
      );
      console.log(`     ${preview(chunk.chunkText)}`);
    });

    console.log("");
  }
}

main()
  .catch((error: unknown) => {
    const message =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    console.error(message);
    process.exit(1);
  })
  .finally(async () => {
    await closeRetrievalPool();
  });
