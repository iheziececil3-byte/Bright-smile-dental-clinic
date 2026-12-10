import { GoogleGenAI } from "@google/genai";
import { retrieveRelevantChunks } from "@/lib/retrieval";

const RAG_DISTANCE_THRESHOLD = Number(process.env.RAG_DISTANCE_THRESHOLD);

function buildPrompt(
  question: string,
  keptChunks: { cardId: string; cardTitle: string; chunkText: string }[],
): string {
  const chunksSection =
    keptChunks.length > 0
      ? keptChunks
          .map(
            (c, i) =>
              `[${i + 1}] Card ID: ${c.cardId}\nCard title: ${c.cardTitle}\nContent:\n${c.chunkText}`,
          )
          .join("\n\n")
      : "(No clinic knowledge chunks were retrieved for this question.)";

  return `You are the Bright Smile Dental Clinic assistant.

Clinic knowledge chunks (labelled by card ID):
${chunksSection}

Question:
${question}

Rules:
- Answer clinic questions only from the chunks above. Do not use outside knowledge for clinic-specific facts.
- If a clinic question is not covered by the chunks, say you don't have that information and give our phone number from the knowledge cards as the number they can call. Use the phone number found in the knowledge cards/chunks (Bright Smile Dental Clinic's number is (555) 014-8320 per the knowledge cards).
- Answer general dental questions from general knowledge and clearly say that the answer is general dental information (not clinic-specific).
- Never invent prices, times, names, or roles.
- Keep the tone warm, concise, and professional.
- Under your reply, show the card titles used. If no clinic knowledge chunks were used, write "Card titles used: none". Format the line exactly as: "Card titles used: <comma-separated titles or none>".`;
}

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_CHAT_MODEL;

  if (!apiKey?.trim()) {
    return Response.json(
      { error: "The chat assistant is not configured yet." },
      { status: 500 },
    );
  }

  if (!model) {
    return Response.json(
      { error: "The chat assistant is not configured yet." },
      { status: 500 },
    );
  }

  if (!Number.isFinite(RAG_DISTANCE_THRESHOLD)) {
    return Response.json(
      { error: "The chat assistant is not configured yet." },
      { status: 500 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const message =
    typeof payload === "object" &&
    payload !== null &&
    "message" in payload &&
    typeof payload.message === "string"
      ? payload.message.trim()
      : "";

  if (!message) {
    return Response.json({ error: "Message is required." }, { status: 400 });
  }

  if (message.length > 2000) {
    return Response.json({ error: "Message is too long." }, { status: 400 });
  }

  try {
    const retrieved = await retrieveRelevantChunks(message, { limit: 2 });

    console.log(`[chat] question: ${message}`);
    for (const chunk of retrieved) {
      const kept = chunk.distance < RAG_DISTANCE_THRESHOLD;
      console.log(
        `[chat] cardId=${chunk.cardId} distance=${chunk.distance.toFixed(6)} kept=${kept} title="${chunk.cardTitle}"`,
      );
    }

    const keptChunks = retrieved.filter(
      (chunk) => chunk.distance < RAG_DISTANCE_THRESHOLD,
    );

    const prompt = buildPrompt(message, keptChunks);

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
    });

    let reply = response.text?.trim();

    if (!reply) {
      throw new Error("Gemini returned an empty response.");
    }

    // Ensure card titles are always shown under the reply.
    if (!/card titles used:/i.test(reply)) {
      const titles = keptChunks.length
        ? [...new Set(keptChunks.map((c) => c.cardTitle))].join(", ")
        : "none";
      reply = `${reply}\n\nCard titles used: ${titles}`;
    }

    return Response.json({ reply });
  } catch (error) {
    console.error("Gemini chat request failed:", error);
    return Response.json(
      {
        error:
          "Sorry, I couldn't reach the clinic assistant just now. Please try again or call the clinic.",
      },
      { status: 502 },
    );
  }
}
