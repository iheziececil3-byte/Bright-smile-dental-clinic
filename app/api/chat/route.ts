import { GoogleGenAI } from "@google/genai";

const SYSTEM_INSTRUCTION = `You are the virtual front-desk assistant for Bright Smile Dental Clinic.
Answer questions about appointments, treatments, opening hours, and general clinic information in a warm, concise, and professional tone.
Do not give medical diagnoses or treatment advice for specific symptoms. For dental emergencies or urgent pain, tell the patient to call the clinic right away.
If you do not know something, say so and suggest calling the clinic.`;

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

  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model,
      contents: message,
      config: { systemInstruction: SYSTEM_INSTRUCTION },
    });

    const reply = response.text?.trim();

    if (!reply) {
      throw new Error("Gemini returned an empty response.");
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
