import { promises as fs } from "node:fs";
import path from "node:path";

export const MAX_CHARS = 1000;

export type CardChunk = {
  position: number;
  content: string;
  characterCount: number;
};

export type CardSource = {
  id: string;
  title: string;
  category: string;
  lastUpdated: Date;
  owner: string;
  fullText: string;
  chunks: CardChunk[];
};

const KNOWLEDGE_DIR = path.join(process.cwd(), "knowledge");

const SECTION_TITLES: Record<string, string> = {
  "1": "Business identity and background",
  "2": "Business overview",
  "3": "Service descriptions",
  "4": "Target customers",
  "5": "How to make service enquiries",
  "6": "Common questions about the business and its services",
  "7": "Frequently asked questions and answers",
  "8": "Outstanding payment requirements",
  "9": "Customer questions on pricing, payments and booking",
};

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ")
    .trim();
}

function getLineValue(text: string, label: string): string {
  const match = text.match(new RegExp(`^${label}:\\s*(.+)$`, "m"));
  if (!match) {
    throw new Error(`Missing "${label}" line in card`);
  }
  return match[1].trim();
}

function splitIntoBlocks(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((block) => normalize(block))
    .filter((block) => block.length > 0);
}

function sectionName(heading: string): string {
  const m = heading.match(/^(\d+(?:\.\d+)?)\.?\s+(.+)$/);
  if (!m) return normalize(heading).toLowerCase();
  const [, number, title] = m;
  const base = SECTION_TITLES[number] ?? title.toLowerCase();
  return `${number} ${base}`.trim();
}

function normalizeItem(text: string): string {
  // Collapse internal whitespace so each fact/FAQ is a single clean block.
  return text.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim();
}

function extractFaqAnswer(block: string): string | null {
  // Keep the answer (the "fact") and include the patient question for context.
  const q = block.match(/^Q:\s*([\s\S]+?)\nA:\s*([\s\S]+)$/);
  if (q) {
    return `Patient question: ${normalizeItem(q[1])} Answer: ${normalizeItem(q[2])}`;
  }
  const a = block.match(/^A:\s*([\s\S]+)$/);
  if (a) {
    return `Answer: ${normalizeItem(a[1])}`;
  }
  return null;
}

function extractFactsAndPhrasings(raw: string): string[] {
  const blocks = splitIntoBlocks(raw);
  const items: string[] = [];

  // Skip document header block and section divider/heading mechanics.
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (/^DOCUMENT ID:/m.test(block)) continue;
    if (/^=+$/.test(block)) continue;

    // Section heading: include a short label as a fact marker only when followed by content.
    if (/^\d+(?:\.\d+)?\.?\s+/.test(block) && !/^(Q|A):/m.test(block)) {
      // If it's a pure heading (single line like "3. SERVICE DESCRIPTIONS"), use it as a context label.
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const headingLine = lines[0];
      const rest = lines.slice(1).join(" ").trim();
      const label = sectionName(headingLine);
      if (rest) {
        // Heading + content in same block (e.g. "3.1 ...\n<body>")
        // Treat the body as a fact; keep the label to preserve meaning.
        if (/PATIENT-SAFE PHRASINGS/i.test(headingLine)) continue;
        if (/COMMON (CUSTOMER )?QUESTIONS/i.test(headingLine)) continue;
        items.push(`${label}: ${normalizeItem(rest)}`);
      } else {
        // Pure heading (section divider label). Keep as a lightweight marker
        // so chunks remain understandable, but only for content sections.
        if (
          !/COMMON (CUSTOMER )?QUESTIONS|FREQUENTLY ASKED QUESTIONS/i.test(
            headingLine,
          )
        ) {
          items.push(`Section: ${label}.`);
        }
      }
      continue;
    }

    // FAQ block: take the answer/patient-safe phrasing, keep the question for context.
    if (/^Q:\s*/m.test(block) || /^A:\s*/m.test(block)) {
      const faq = extractFaqAnswer(block);
      if (faq) items.push(faq);
      continue;
    }

    // Plain fact paragraph / list item.
    items.push(normalizeItem(block));
  }

  // Deduplicate exact repeats while preserving order.
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function splitOversized(text: string, maxLen: number): string[] {
  if (text.length <= maxLen) return [text];

  // Prefer sentence boundaries, then spaces.
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [text];
  const pieces: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim()) pieces.push(current.trim());
    current = "";
  };

  for (const sentenceRaw of sentences) {
    const sentence = sentenceRaw.trim();
    if (!sentence) continue;

    if (sentence.length > maxLen) {
      pushCurrent();
      // Hard-wrap on spaces as a last resort.
      let remaining = sentence;
      while (remaining.length > maxLen) {
        let cut = remaining.lastIndexOf(" ", maxLen);
        if (cut < Math.floor(maxLen * 0.5)) cut = maxLen;
        pieces.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut).trim();
      }
      if (remaining) current = remaining;
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      pushCurrent();
      current = sentence;
    }
  }
  pushCurrent();
  return pieces;
}

function buildChunks(cardId: string, title: string, items: string[]): string[] {
  const header = `Card ID: ${cardId}\nTitle: ${title}\nContent:`;
  const body = items.join("\n\n");
  const full = `${header}\n${body}`;

  if (full.length <= MAX_CHARS) {
    return [full];
  }

  // Split at paragraph/item breaks into pieces under MAX_CHARS, with title at start of each.
  const chunks: string[] = [];
  let currentItems: string[] = [];

  const render = (parts: string[]): string => `${header}\n${parts.join("\n\n")}`;

  const flush = () => {
    if (currentItems.length === 0) return;
    chunks.push(render(currentItems));
    currentItems = [];
  };

  for (const item of items) {
    const candidateItems = [...currentItems, item];
    const candidate = render(candidateItems);

    if (candidate.length <= MAX_CHARS) {
      currentItems = candidateItems;
      continue;
    }

    // Current buffer is full; flush it and start fresh.
    flush();

    const single = render([item]);
    if (single.length <= MAX_CHARS) {
      currentItems = [item];
      continue;
    }

    // A single item is too large even alone: split it, keeping the header on every piece.
    const overhead = `${header}\n`.length;
    const available = Math.max(120, MAX_CHARS - overhead);
    const parts = splitOversized(item, available);
    for (const part of parts) {
      chunks.push(render([part]));
    }
    currentItems = [];
  }

  flush();
  return chunks;
}

export function parseCard(rawInput: string): CardSource {
  const raw = normalize(rawInput);

  const id = getLineValue(raw, "DOCUMENT ID");
  const title = getLineValue(raw, "TITLE");
  const category = getLineValue(raw, "CATEGORY");
  const lastUpdatedRaw = getLineValue(raw, "LAST UPDATED");

  const lastUpdated = new Date(`${lastUpdatedRaw}T00:00:00.000Z`);
  if (Number.isNaN(lastUpdated.getTime())) {
    throw new Error(`Invalid LAST UPDATED date "${lastUpdatedRaw}" for ${id}`);
  }

  // The owner is the clinic name before the descriptive subtitle in the title.
  const owner = title.split(" - ")[0]?.trim() || "Bright Smile Dental Clinic";

  const items = extractFactsAndPhrasings(raw);
  if (items.length === 0) {
    throw new Error(`No fact/FAQ content extracted from ${id}`);
  }

  const contents = buildChunks(id, title, items);

  return {
    id,
    title,
    category,
    lastUpdated,
    owner,
    fullText: raw,
    chunks: contents.map((content, index) => ({
      position: index + 1,
      content,
      characterCount: content.length,
    })),
  };
}

export async function getCardFiles(): Promise<string[]> {
  const entries = await fs.readdir(KNOWLEDGE_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /^BSD-\d+\.txt$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function loadCardSources(): Promise<CardSource[]> {
  const files = await getCardFiles();
  if (files.length === 0) {
    throw new Error(`No BSD card files found in ${KNOWLEDGE_DIR}`);
  }

  const cards: CardSource[] = [];
  for (const fileName of files) {
    const raw = await fs.readFile(path.join(KNOWLEDGE_DIR, fileName), "utf8");
    cards.push(parseCard(raw));
  }
  return cards;
}
