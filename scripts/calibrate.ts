import "dotenv/config";
import { closeRetrievalPool, retrieveRelevantChunks } from "../lib/retrieval.ts";

const CLINIC_QUESTIONS = [
  "Are you open on Saturdays?",
  "Can I come in on a sunday with a toothache?",
  "Can I use a straw after an extraction?",
  "Is the review visit for the tooth extraction free?",
] as const;

const GENERAL_QUESTIONS = [
  "Why do my gums bleed?",
  "What causes bad breath?",
  "How often should I change my toothbrush?",
  "Is fluoride toothpaste the best?",
] as const;

type Result = {
  question: string;
  cardId: string;
  cardTitle: string;
  distance: number;
};

async function closest(question: string): Promise<Result> {
  const chunks = await retrieveRelevantChunks(question, { limit: 1 });
  if (chunks.length === 0) {
    throw new Error(`No chunks returned for question: ${question}`);
  }
  const [top] = chunks;
  return {
    question,
    cardId: top.cardId,
    cardTitle: top.cardTitle,
    distance: top.distance,
  };
}

function printResult(label: string, result: Result): void {
  console.log(`${label}: ${result.question}`);
  console.log(
    `  closest: ${result.cardId} | ${result.cardTitle} | distance=${result.distance.toFixed(6)}`,
  );
}

async function main(): Promise<void> {
  console.log("=== Clinic questions ===");
  const clinicResults: Result[] = [];
  for (const question of CLINIC_QUESTIONS) {
    const result = await closest(question);
    clinicResults.push(result);
    printResult("Q", result);
  }

  console.log("");
  console.log("=== General questions ===");
  const generalResults: Result[] = [];
  for (const question of GENERAL_QUESTIONS) {
    const result = await closest(question);
    generalResults.push(result);
    printResult("Q", result);
  }

  const a = Math.max(...clinicResults.map((r) => r.distance));
  const b = Math.min(...generalResults.map((r) => r.distance));
  const midpoint = (a + b) / 2;

  console.log("");
  console.log(`A (largest closest distance among clinic questions): ${a.toFixed(6)}`);
  console.log(`B (smallest closest distance among general questions): ${b.toFixed(6)}`);

  if (a < b) {
    console.log(
      `Threshold (halfway between A and B): ${midpoint.toFixed(6)}`,
    );
  } else {
    console.log(
      `No clean separation: A (${a.toFixed(6)}) is not smaller than B (${b.toFixed(6)}).`,
    );
    console.log(`Midpoint would be: ${midpoint.toFixed(6)}`);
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
