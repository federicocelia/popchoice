import { prisma } from '../../lib/prisma.js';
import { backfillCatalogueGenres } from './catalogue.genres.backfill.js';

async function main(): Promise<void> {
  try {
    console.log('Starting catalogue genre backfill...');

    const result = await backfillCatalogueGenres();

    console.log('Catalogue genre backfill completed:');
    console.log(result);
  } catch (error) {
    console.error(
      'Catalogue genre backfill failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );

    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
