import { readFile, writeFile } from 'node:fs/promises';

import { summarizeEvaluation } from './evaluation.summary.js';

const INPUT_FILE = 'evaluation-reviewed.json';
const OUTPUT_FILE = 'evaluation-baseline.json';

async function main(): Promise<void> {
  const contents = await readFile(INPUT_FILE, 'utf8');

  const results: unknown = JSON.parse(contents);

  const summary = summarizeEvaluation(results);

  await writeFile(OUTPUT_FILE, JSON.stringify(summary, null, 2), 'utf8');

  console.log('Recommendation evaluation baseline:');
  console.log(summary);

  console.log(`Baseline saved to ${OUTPUT_FILE}`);
}

main().catch((error: unknown) => {
  console.error(
    'Evaluation baseline failed:',
    error instanceof Error ? error.message : 'Unknown error',
  );

  process.exitCode = 1;
});
