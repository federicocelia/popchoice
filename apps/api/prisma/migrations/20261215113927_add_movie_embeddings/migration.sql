-- CreateTable
CREATE TABLE "MovieEmbedding" (
    "id" TEXT NOT NULL,
    "movieId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "embedding" vector NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovieEmbedding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MovieEmbedding_movieId_idx" ON "MovieEmbedding"("movieId");

-- CreateIndex
CREATE UNIQUE INDEX "MovieEmbedding_movieId_modelId_contentHash_key" ON "MovieEmbedding"("movieId", "modelId", "contentHash");

-- AddForeignKey
ALTER TABLE "MovieEmbedding" ADD CONSTRAINT "MovieEmbedding_movieId_fkey" FOREIGN KEY ("movieId") REFERENCES "Movie"("id") ON DELETE CASCADE ON UPDATE CASCADE;
