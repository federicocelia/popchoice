/*
  Warnings:

  - A unique constraint covering the columns `[sessionId,order]` on the table `SessionRecommendation` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[sessionId,movieId]` on the table `SessionRecommendation` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `order` to the `SessionRecommendation` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "RecommendationSession" ADD COLUMN     "currentPosition" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SessionRecommendation" ADD COLUMN     "order" INTEGER NOT NULL,
ADD COLUMN     "score" DOUBLE PRECISION NOT NULL DEFAULT 1.0;

-- CreateIndex
CREATE UNIQUE INDEX "SessionRecommendation_sessionId_order_key" ON "SessionRecommendation"("sessionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "SessionRecommendation_sessionId_movieId_key" ON "SessionRecommendation"("sessionId", "movieId");
