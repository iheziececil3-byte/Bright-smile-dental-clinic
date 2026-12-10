# Bright Smile Dental Clinic — RAG Front-Desk Assistant

A Next.js App Router virtual front-desk assistant for the fictional **Bright Smile Dental Clinic**, built with **Google Gemini (`@google/genai`)**, **PostgreSQL + `pgvector`**, and **Prisma 7** to demonstrate an end-to-end Retrieval-Augmented Generation (RAG) workflow.

---

## Features

- **Front-Desk Chat Interface** ([app/page.tsx](app/page.tsx)): Clean responsive chat UI with keyboard submission (`Enter` to send, `Shift+Enter` for newline), loading indicator, and automatic scroll-to-latest.
- **Grounded RAG API** ([app/api/chat/route.ts](app/api/chat/route.ts)):
  - Embeds incoming questions and retrieves the closest knowledge chunks from PostgreSQL using cosine distance (`<=>`).
  - Filters retrieved chunks against `RAG_DISTANCE_THRESHOLD`.
  - Instructs Gemini to answer clinic-specific questions strictly from retrieved chunks, provide the clinic's phone number (`(555) 014-8320`) when clinic details are unavailable, and label general dental knowledge clearly.
  - Appends `Card titles used: <titles or none>` beneath every assistant reply.
- **Knowledge Card Chunker & Ingestion Pipeline** ([scripts/lib/chunker.ts](scripts/lib/chunker.ts), [scripts/ingest.ts](scripts/ingest.ts)):
  - Parses structured `BSD-*.txt` knowledge cards from `knowledge/`.
  - Splits content cleanly into self-contained chunks (`<= 1000` characters) while preserving card ID and title context.
  - Generates Gemini `RETRIEVAL_DOCUMENT` embeddings with retry/backoff and safely re-ingests cards and `vector(768)` embeddings into PostgreSQL.
- **Diagnostics & Threshold Calibration** ([scripts/embed-test.ts](scripts/embed-test.ts), [scripts/retrieve-test.ts](scripts/retrieve-test.ts), [scripts/calibrate.ts](scripts/calibrate.ts)):
  - CLI utilities to verify embedding dimensions, inspect top-k vector matches, and compute a midpoint cosine-distance threshold separating clinic-specific queries from general dental questions.

---

## Tech Stack

- **Framework**: Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `^5`
- **Styling**: Tailwind CSS `4.3.3`
- **AI & Embeddings**: `@google/genai` (`^3.6.0`)
- **Database & Vector Search**: PostgreSQL with `pgvector` (`vector(768)`), `pg` (`^8.23.1`), Prisma `^7.10.1` (`@prisma/adapter-pg`)

---

## Project Structure

```text
.
├── app/
│   ├── api/chat/route.ts         # POST /api/chat RAG endpoint
│   ├── globals.css               # Global Tailwind styles
│   ├── layout.tsx                # Root layout and metadata
│   └── page.tsx                  # Chat receptionist UI
├── knowledge/
│   ├── BSD-01.txt                # Business profile & services
│   ├── BSD-02.txt                # Pricing, payments & booking policies
│   └── BSD-03.txt                # Operating hours, appointments & FAQs
├── lib/
│   └── retrieval.ts              # Query embedding & pgvector similarity search
├── prisma/
│   ├── migrations/               # SQL migrations (tables + pgvector extension)
│   └── schema.prisma             # Card and Chunk Prisma models
├── prisma7.config.ts             # Prisma 7 datasource & migrations config
├── scripts/
│   ├── lib/chunker.ts            # Knowledge card parser and chunk builder
│   ├── chunk.ts                  # Preview parsed chunks locally
│   ├── embed-test.ts             # Test Gemini query embeddings
│   ├── ingest.ts                 # Chunk, embed, and store cards in Postgres
│   ├── retrieve-test.ts          # Test cosine-distance retrieval against Postgres
│   └── calibrate.ts              # Calibrate RAG_DISTANCE_THRESHOLD
├── package.json
└── tsconfig.json
```

---

## How the RAG Pipeline Works

### 1. Knowledge Cards & Chunking
Knowledge files live in `knowledge/` and follow the `BSD-<digits>.txt` naming convention (`BSD-01.txt`, `BSD-02.txt`, `BSD-03.txt`). Each card contains metadata headers (`DOCUMENT ID`, `TITLE`, `CATEGORY`, `PURPOSE`, `SOURCE`, `VERSION`, `LAST UPDATED`), numbered sections, and Q&A blocks.

When `loadCardSources()` runs in [scripts/lib/chunker.ts](scripts/lib/chunker.ts):
1. Text is normalized (line endings, quotes, dashes, whitespace).
2. Sections and `Q:`/`A:` blocks are extracted and deduplicated.
3. Items are grouped into chunks up to `MAX_CHARS = 1000`, each prefixed with:
   ```text
   Card ID: <id>
   Title: <title>
   Content:
   ```

### 2. Embedding & Storage
Running `npm run ingest` ([scripts/ingest.ts](scripts/ingest.ts)):
1. Formats each chunk as `title: <card.title> | text: <chunk.content>`.
2. Requests a `768`-dimensional embedding (configurable via `EMBEDDING_DIMENSIONS`) using `taskType: "RETRIEVAL_DOCUMENT"`.
3. Upserts the parent record in `"cards"`, deletes prior rows for that `cardId` in `"chunks"`, and inserts the new chunks with `$5::vector` in a PostgreSQL transaction.
4. Verifies that every stored chunk has a non-null embedding matching the expected vector dimension.

### 3. Retrieval & Chat Generation
When a user sends a message to `POST /api/chat` ([app/api/chat/route.ts](app/api/chat/route.ts)):
1. Validates configuration (`GEMINI_API_KEY`, `GEMINI_CHAT_MODEL`, `RAG_DISTANCE_THRESHOLD`) and message length (`1`–`2000` characters).
2. Calls `retrieveRelevantChunks(message, { limit: 2 })` in [lib/retrieval.ts](lib/retrieval.ts), which embeds the question with `taskType: "RETRIEVAL_QUERY"` and ranks chunks by `ch."embedding" <=> $1::vector`.
3. Keeps only chunks with `distance < RAG_DISTANCE_THRESHOLD`.
4. Sends the kept chunks and question to Gemini with strict grounding rules and guarantees a `Card titles used: ...` footer line on the returned `reply`.

---

## Prerequisites

- **Node.js**: Version supporting `--experimental-strip-types` (Node.js `22.6+` / `24+`)
- **PostgreSQL**: Local or hosted PostgreSQL instance with the **`pgvector`** extension available
- **Google Gemini API Key**: Required for both chat generation and text embeddings

---

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Create a `.env` file in the project root:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
EMBEDDING_DIMENSIONS=768

DATABASE_URL="postgresql://postgres:postgres@localhost:5433/dental_rag?schema=public"

RAG_DISTANCE_THRESHOLD=0.355659
```

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key used by the chat route, retrieval helper, and scripts. |
| `GEMINI_CHAT_MODEL` | Gemini model ID used in `POST /api/chat`. |
| `GEMINI_EMBEDDING_MODEL` | Gemini embedding model ID used for document ingestion and query embedding. |
| `EMBEDDING_DIMENSIONS` | Positive integer matching the `vector(...)` column size in `prisma/schema.prisma` (default `768`). |
| `DATABASE_URL` | PostgreSQL connection string used by Prisma (`prisma7.config.ts`) and `pg`. |
| `RAG_DISTANCE_THRESHOLD` | Maximum cosine distance (`<=>`) for a retrieved chunk to be kept as clinic context. |

### 3. Apply database migrations

Ensure the target PostgreSQL database exists and supports `pgvector`, then run:

```bash
npx prisma migrate deploy --config prisma7.config.ts
```

This creates the `cards` and `chunks` tables, enables `CREATE EXTENSION IF NOT EXISTS vector`, and adds the `embedding vector(768)` column.

### 4. Ingest the knowledge cards

Optionally preview the chunking output first:

```bash
npm run chunk
```

Then embed and store all knowledge cards in PostgreSQL:

```bash
npm run ingest
```

### 5. (Optional) Calibrate the retrieval threshold

To inspect cosine distances for clinic vs. general dental questions and calculate a midpoint threshold:

```bash
npm run calibrate
```

Update `RAG_DISTANCE_THRESHOLD` in `.env` with the recommended value if you add or substantially rewrite knowledge cards.

### 6. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser to chat with the Bright Smile Dental Clinic assistant.

---

## Adding or Updating Knowledge Cards

1. Edit an existing file in `knowledge/` (`BSD-01.txt`, `BSD-02.txt`, `BSD-03.txt`) or add a new file matching `BSD-<digits>.txt` (for example, `BSD-04.txt`).
2. Ensure the top of the file includes the required header lines:
   ```text
   DOCUMENT ID: BSD-04
   TITLE: Bright Smile Dental Clinic — Your Topic
   CATEGORY: Topic Category
   PURPOSE: Brief summary of what this document covers.
   SOURCE: Fictional information created for RAG learning.
   VERSION: 1.0
   LAST UPDATED: YYYY-MM-DD
   ```
3. Re-run ingestion to refresh the database:
   ```bash
   npm run ingest
   ```
   `ingest.ts` is idempotent: it upserts each card and replaces its stored chunks and embeddings cleanly.

---

## Available Scripts

| Command | Script | Purpose |
| --- | --- | --- |
| `npm run dev` | `next dev` | Start the Next.js development server. |
| `npm run build` | `next build` | Build the Next.js production bundle. |
| `npm run start` | `next start` | Start the Next.js production server. |
| `npm run lint` | `eslint` | Run ESLint across the project. |
| `npm run chunk` | `scripts/chunk.ts` | Parse `knowledge/BSD-*.txt` and print chunk previews and counts. |
| `npm run embed-test` | `scripts/embed-test.ts` | Test Gemini `RETRIEVAL_QUERY` embedding generation on sample prompts. |
| `npm run ingest` | `scripts/ingest.ts` | Chunk, embed, store, and verify all knowledge cards in PostgreSQL. |
| `npm run retrieve-test` | `scripts/retrieve-test.ts` | Run sample similarity searches against PostgreSQL and print distances. |
| `npm run calibrate` | `scripts/calibrate.ts` | Compare clinic vs. general question distances to suggest `RAG_DISTANCE_THRESHOLD`. |

---

## Notes

- All clinic information in `knowledge/` (address, phone number `(555) 014-8320`, email `reception@brightsmiledental.example`, prices, and policies) is **fictional data** created for RAG experimentation.
- Keep `.env` out of version control (already ignored via `.gitignore`).
