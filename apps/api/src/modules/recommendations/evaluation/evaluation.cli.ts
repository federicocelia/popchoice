import { writeFile } from 'node:fs/promises';

import { prisma } from '../../../lib/prisma.js';

import { generateQueryEmbedding } from '../embeddings/query-embedding.js';
import { findSemanticMovies } from '../providers/semantic.provider.js';

import { evaluationCases } from './evaluation.fixtures.js';

const TOP_K = 5;
const OUTPUT_FILE = 'evaluation-results.json';

async function main(): Promise<void> {
  const results = [];

  for (const testCase of evaluationCases) {
    const query = await generateQueryEmbedding(testCase.answers);

    const matches = await findSemanticMovies(query, TOP_K);

    const movies = await prisma.movie.findMany({
      where: {
        id: {
          in: matches.map((match) => match.movieId),
        },
      },
      select: {
        id: true,
        title: true,
        year: true,
        genres: true,
        description: true,
      },
    });

    const movieById = new Map(movies.map((movie) => [movie.id, movie]));

    const recommendations = matches.map((match, index) => ({
      rank: index + 1,
      movieId: match.movieId,
      title: movieById.get(match.movieId)?.title ?? null,
      year: movieById.get(match.movieId)?.year ?? null,
      genres: movieById.get(match.movieId)?.genres ?? [],
      description: movieById.get(match.movieId)?.description ?? null,
      similarityScore: match.score,
      relevance: null as number | null,
      violatesConstraint: null as boolean | null,
    }));

    results.push({
      caseId: testCase.id,
      scenario: testCase.scenario,
      answers: testCase.answers,
      expectedThemes: testCase.expectedThemes,
      exclusions: testCase.exclusions,
      recommendations,
    });

    console.log(`${testCase.id}: ${recommendations.length} candidates retrieved`);
  }

  await writeFile(OUTPUT_FILE, JSON.stringify(results, null, 2), 'utf8');

  console.log(`Evaluation results saved to ${OUTPUT_FILE}`);
}

main()
  .catch((error: unknown) => {
    console.error('Evaluation failed:', error instanceof Error ? error.message : 'Unknown error');

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
