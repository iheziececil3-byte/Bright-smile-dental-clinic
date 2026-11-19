"use client";

import { useEffect, useRef, useState } from "react";

type Message = {
  id: number;
  role: "user" | "assistant";
  text: string;
};

type ChatResponse = {
  reply?: unknown;
  error?: unknown;
};

const WELCOME_MESSAGE: Message = {
  id: 1,
  role: "assistant",
  text: "Hi! Welcome to Bright Smile Dental Clinic. Ask us about appointments, treatments, or opening hours.",
};

const FALLBACK_ERROR =
  "Sorry, something went wrong. Please try again or call the clinic.";

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const nextId = useRef(2);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending]);

  function addMessage(role: Message["role"], text: string) {
    setMessages((current) => [...current, { id: nextId.current++, role, text }]);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = draft.trim();
    if (!text || isSending) return;

    addMessage("user", text);
    setDraft("");
    setIsSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });

      const data = (await response.json()) as ChatResponse;

      if (!response.ok || typeof data.reply !== "string") {
        addMessage(
          "assistant",
          typeof data.error === "string" ? data.error : FALLBACK_ERROR,
        );
        return;
      }

      addMessage("assistant", data.reply);
    } catch {
      addMessage("assistant", FALLBACK_ERROR);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-900 sm:px-6">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-600 text-lg font-semibold text-white">
            B
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Bright Smile Dental Clinic
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Chat with our front desk
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 overflow-y-auto px-4 py-6 sm:px-6">
        <ul
          className="flex flex-1 flex-col gap-3"
          aria-live="polite"
          aria-label="Conversation"
        >
          {messages.map((message) => (
            <li
              key={message.id}
              className={
                message.role === "user"
                  ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-sky-600 px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-white"
                  : "mr-auto max-w-[85%] rounded-2xl rounded-bl-sm border border-zinc-200 bg-white px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              }
            >
              <span className="sr-only">
                {message.role === "user" ? "You said: " : "Clinic said: "}
              </span>
              {message.text}
            </li>
          ))}
          {isSending && (
            <li className="mr-auto rounded-2xl rounded-bl-sm border border-zinc-200 bg-white px-4 py-2.5 text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Typing…
            </li>
          )}
        </ul>
        <div ref={bottomRef} />
      </main>

      <footer className="border-t border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900 sm:px-6">
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-3xl items-end gap-2"
        >
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <textarea
            id="message"
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Type your message…"
            className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:placeholder:text-zinc-500"
          />
          <button
            type="submit"
            disabled={!draft.trim() || isSending}
            className="h-11 shrink-0 rounded-xl bg-sky-600 px-5 text-sm font-medium text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
          >
            Send
          </button>
        </form>
      </footer>
    </div>
  );
}
