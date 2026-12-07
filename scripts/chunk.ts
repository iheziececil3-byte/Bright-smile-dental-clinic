import { loadCardSources } from "./lib/chunker.ts";

async function main(): Promise<void> {
  const cards = await loadCardSources();

  let totalChunks = 0;

  for (const card of cards) {
    for (const chunk of card.chunks) {
      totalChunks++;

      const header = [
        "=".repeat(80),
        `CARD ID: ${card.id}`,
        `CHUNK: ${chunk.position}/${card.chunks.length}`,
        `CHARACTER COUNT: ${chunk.characterCount}`,
        "-".repeat(80),
      ].join("\n");

      console.log(header);
      console.log(chunk.content);
      console.log();
    }
  }

  console.log("=".repeat(80));
  console.log(`TOTAL CHUNKS: ${totalChunks}`);
  for (const card of cards) {
    console.log(`${card.id}: ${card.chunks.length} chunk(s)`);
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(message);
  process.exit(1);
});
