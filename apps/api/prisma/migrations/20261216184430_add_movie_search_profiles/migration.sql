-- CreateTable
CREATE TABLE "MovieSearchProfile" (
    "movieId" TEXT NOT NULL,
    "genres" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "themes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "moods" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "qualityScore" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "MovieSearchProfile_pkey" PRIMARY KEY ("movieId")
);

-- AddForeignKey
ALTER TABLE "MovieSearchProfile" ADD CONSTRAINT "MovieSearchProfile_movieId_fkey" FOREIGN KEY ("movieId") REFERENCES "Movie"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexed genre matching.
CREATE INDEX "MovieSearchProfile_genres_gin"
ON "MovieSearchProfile"
USING GIN ("genres");

-- Indexed narrative-theme matching.
CREATE INDEX "MovieSearchProfile_themes_gin"
ON "MovieSearchProfile"
USING GIN ("themes");

-- Indexed mood matching.
CREATE INDEX "MovieSearchProfile_moods_gin"
ON "MovieSearchProfile"
USING GIN ("moods");

-- Stable, indexed quality ordering.
CREATE INDEX "MovieSearchProfile_quality_idx"
ON "MovieSearchProfile" ("qualityScore" DESC, "movieId" ASC);