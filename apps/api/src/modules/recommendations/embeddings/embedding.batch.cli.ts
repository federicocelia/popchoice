import { prisma } from '../../../lib/prisma.js';

import { embedMovieBatch } from './embedding.batch.js';

const BATCH_SIZE = 10;

async function main(): Promise<void> {
  const totalMovies = await prisma.movie.count();

  const totals = {
    requested: 0,
    embedded: 0,
    skipped: 0,
    failed: 0,
  };

  for (let offset = 0; offset < totalMovies; offset += BATCH_SIZE) {
    const result = await embedMovieBatch(BATCH_SIZE, offset);

    totals.requested += result.requested;
    totals.embedded += result.embedded;
    totals.skipped += result.skipped;
    totals.failed += result.failed;

    console.log(`Batch ${Math.floor(offset / BATCH_SIZE) + 1}:`, result);
  }

  console.log('Embedding totals:', totals);

  if (totals.failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      'Embedding batch failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
