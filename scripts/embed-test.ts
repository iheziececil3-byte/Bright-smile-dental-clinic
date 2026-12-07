import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const SENTENCES = [
  "What time do you open on saturdays?",
  "What are your weekend hours?",
  "Can I use a straw after a tooth removal?",
] as const;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function main(): Promise<void> {
  const apiKey = requireEnv("GEMINI_API_KEY");
  const model = requireEnv("GEMINI_EMBEDDING_MODEL");

  const dimensionsRaw = requireEnv("EMBEDDING_DIMENSIONS");
  const dimensions = Number(dimensionsRaw);
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error(
      `EMBEDDING_DIMENSIONS must be a positive integer, got "${dimensionsRaw}"`,
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  console.log(`Model: ${model}`);
  console.log(`Task type: RETRIEVAL_QUERY (search)`);
  console.log(`Requested dimensions: ${dimensions}`);
  console.log(`Sentences sent: ${SENTENCES.length}`);
  console.log("");

  // This model is multimodal, so the SDK merges multiple strings into a single
  // request. Embed each sentence separately to get one embedding per sentence.
  let failures = 0;
  for (let index = 0; index < SENTENCES.length; index++) {
    const sentence = SENTENCES[index];
    console.log(`${index + 1}. "${sentence}"`);

    try {
      // Format the input as a search query so it matches stored knowledge.
      const response = await ai.models.embedContent({
        model,
        contents: sentence,
        config: {
          taskType: "RETRIEVAL_QUERY",
          outputDimensionality: dimensions,
        },
      });

      const values = response.embeddings?.[0]?.values ?? [];
      console.log(`   numbers returned: ${values.length}`);
      if (values.length === 0) failures++;
    } catch (error) {
      failures++;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`   ERROR: ${message}`);
    }
  }

  console.log("");
  console.log(
    `Embeddings returned: ${SENTENCES.length - failures}/${SENTENCES.length}`,
  );
  if (failures > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(message);
  process.exit(1);
});
