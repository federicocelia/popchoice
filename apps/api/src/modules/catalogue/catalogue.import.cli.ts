import { prisma } from '../../lib/prisma.js';
import { importCatalogueSample } from './catalogue.import.js';

const SAMPLE_TMDB_IDS = [438631, 550, 27205, 157336, 603];

async function main(): Promise<void> {
  try {
    const result = await importCatalogueSample(SAMPLE_TMDB_IDS);

    console.log('Catalogue import completed:', result);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    'Catalogue import failed:',
    error instanceof Error ? error.message : 'Unknown error',
  );

  process.exitCode = 1;
});
