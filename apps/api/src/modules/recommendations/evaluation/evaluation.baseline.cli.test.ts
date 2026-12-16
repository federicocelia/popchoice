import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  summarizeEvaluation: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
}));

vi.mock('./evaluation.summary.js', () => ({
  summarizeEvaluation: mocks.summarizeEvaluation,
}));

const originalExitCode = process.exitCode;

const reviewedResults = [
  {
    caseId: 'exploration-1',
    recommendations: [
      {
        rank: 1,
        relevance: 2,
        violatesConstraint: false,
      },
    ],
  },
];

const baseline = {
  totalCases: 1,
  totalRecommendations: 1,
  reviewedRecommendations: 1,
  unreviewedRecommendations: 0,
  averageRelevance: 2,
  reviewedPrecisionAt5: 1,
  assessedConstraints: 1,
  confirmedConstraintViolations: 0,
};

async function executeCli(): Promise<void> {
  await import('./evaluation.baseline.cli.js');
}

async function waitForCompletion(): Promise<void> {
  await vi.waitFor(() => {
    expect(mocks.writeFile).toHaveBeenCalledOnce();
  });
}

describe('evaluation baseline CLI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();

    process.exitCode = 0;

    mocks.readFile.mockResolvedValue(JSON.stringify(reviewedResults));
    mocks.summarizeEvaluation.mockReturnValue(baseline);
    mocks.writeFile.mockResolvedValue(undefined);

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  describe('successful baseline generation', () => {
    it('reads the reviewed evaluation dataset', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.readFile).toHaveBeenCalledExactlyOnceWith('evaluation-reviewed.json', 'utf8');
    });

    it('passes parsed review data to the summary function', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.summarizeEvaluation).toHaveBeenCalledExactlyOnceWith(reviewedResults);
    });

    it('writes the calculated baseline as formatted JSON', async () => {
      await executeCli();
      await waitForCompletion();

      expect(mocks.writeFile).toHaveBeenCalledExactlyOnceWith(
        'evaluation-baseline.json',
        JSON.stringify(baseline, null, 2),
        'utf8',
      );
    });

    it('reports successful baseline generation', async () => {
      await executeCli();
      await waitForCompletion();

      expect(console.log).toHaveBeenCalledWith('Recommendation evaluation baseline:');

      expect(console.log).toHaveBeenCalledWith(baseline);

      expect(console.log).toHaveBeenCalledWith('Baseline saved to evaluation-baseline.json');

      expect(process.exitCode).toBe(0);
    });
  });

  describe('failure handling', () => {
    it('handles reviewed file read failures', async () => {
      mocks.readFile.mockRejectedValue(new Error('File not found'));

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.summarizeEvaluation).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(console.error).toHaveBeenCalledWith('Evaluation baseline failed:', 'File not found');
    });

    it('rejects malformed JSON without writing a baseline', async () => {
      mocks.readFile.mockResolvedValue('{invalid-json');

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.summarizeEvaluation).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();
    });

    it('handles evaluation validation failures', async () => {
      mocks.summarizeEvaluation.mockImplementation(() => {
        throw new Error('Invalid evaluation data');
      });

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(console.error).toHaveBeenCalledWith(
        'Evaluation baseline failed:',
        'Invalid evaluation data',
      );
    });

    it('handles baseline file write failures', async () => {
      mocks.writeFile.mockRejectedValue(new Error('Permission denied'));

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(console.error).toHaveBeenCalledWith(
        'Evaluation baseline failed:',
        'Permission denied',
      );
    });

    it('handles non-Error exceptions safely', async () => {
      mocks.readFile.mockRejectedValue('Unexpected failure');

      await executeCli();

      await vi.waitFor(() => {
        expect(process.exitCode).toBe(1);
      });

      expect(console.error).toHaveBeenCalledWith('Evaluation baseline failed:', 'Unknown error');
    });
  });
});
