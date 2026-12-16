-- CreateTable
CREATE TABLE "CatalogueGenre" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "CatalogueGenre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogueGenre_name_key" ON "CatalogueGenre"("name");
