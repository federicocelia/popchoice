-- Prevent empty or whitespace-only genre names.
ALTER TABLE "CatalogueGenre"
ADD CONSTRAINT "CatalogueGenre_name_not_blank"
CHECK (LENGTH(BTRIM("name")) > 0);

-- Prevent duplicates regardless of capitalization
-- or surrounding whitespace.
CREATE UNIQUE INDEX "CatalogueGenre_normalized_name_unique"
ON "CatalogueGenre" (LOWER(BTRIM("name")));