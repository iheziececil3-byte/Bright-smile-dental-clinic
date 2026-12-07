-- CreateTable
CREATE TABLE "cards" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "lastUpdated" TIMESTAMP(3) NOT NULL,
    "owner" TEXT NOT NULL,
    "fullText" TEXT NOT NULL,

    CONSTRAINT "cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chunks" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "content" TEXT NOT NULL,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chunks_cardId_idx" ON "chunks"("cardId");

-- CreateIndex
CREATE UNIQUE INDEX "chunks_cardId_position_key" ON "chunks"("cardId", "position");

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
