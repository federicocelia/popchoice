-- Reject blank genre names.
ALTER TABLE "CatalogueGenre"
ADD CONSTRAINT "CatalogueGenre_name_not_blank"
CHECK (LENGTH(BTRIM("name")) > 0);

-- Enforce case-insensitive and whitespace-normalized uniqueness.
CREATE UNIQUE INDEX "CatalogueGenre_normalized_name_unique"
ON "CatalogueGenre" (LOWER(BTRIM("name")));
