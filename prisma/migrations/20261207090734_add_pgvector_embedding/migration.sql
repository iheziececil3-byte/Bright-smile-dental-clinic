-- Enable pgvector (provides the vector type)
CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "chunks" ADD COLUMN     "embedding" vector(768);
