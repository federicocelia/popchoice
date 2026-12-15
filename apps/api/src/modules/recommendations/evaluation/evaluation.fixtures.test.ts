import { describe, expect, it } from 'vitest';
import { answerSchema } from '@popchoice/contracts';

import { evaluationCases, type EvaluationCase } from './evaluation.fixtures.js';

const EXPECTED_SCENARIOS = [
  'emotional-exploration',
  'psychological-mystery',
  'uplifting',
  'psychological-horror',
  'romance',
  'adventure-survival',
  'conflicting-preferences',
];

describe('Evaluation fixtures', () => {
  describe('Dataset structure', () => {
    it('contains exactly 21 evaluation cases', () => {
      expect(evaluationCases).toHaveLength(21);
    });

    it('contains all seven expected scenarios', () => {
      const scenarios = new Set(evaluationCases.map((testCase) => testCase.scenario));

      expect([...scenarios].sort()).toEqual([...EXPECTED_SCENARIOS].sort());
    });

    it('contains exactly three variations per scenario', () => {
      for (const scenario of EXPECTED_SCENARIOS) {
        const cases = evaluationCases.filter((testCase) => testCase.scenario === scenario);

        expect(cases).toHaveLength(3);
      }
    });

    it('assigns a unique identifier to every case', () => {
      const ids = evaluationCases.map((testCase) => testCase.id);

      expect(new Set(ids).size).toBe(ids.length);
    });

    it('uses stable identifiers derived from scenario names', () => {
      for (const scenario of EXPECTED_SCENARIOS) {
        const ids = evaluationCases
          .filter((testCase) => testCase.scenario === scenario)
          .map((testCase) => testCase.id);

        expect(ids).toEqual([`${scenario}-1`, `${scenario}-2`, `${scenario}-3`]);
      }
    });
  });

  describe('Questionnaire validity', () => {
    it.each(evaluationCases)('validates questionnaire $id', (testCase) => {
      const result = answerSchema.safeParse(testCase.answers);

      expect(result.success).toBe(true);
    });

    it('contains three meaningful questionnaire answers per case', () => {
      for (const testCase of evaluationCases) {
        expect(testCase.answers.favoriteMovieAndWhy.trim()).not.toBe('');
        expect(testCase.answers.releasePreference.trim()).not.toBe('');
        expect(testCase.answers.moodPreference.trim()).not.toBe('');
      }
    });

    it('does not duplicate questionnaire inputs', () => {
      const answers = evaluationCases.map((testCase) => JSON.stringify(testCase.answers));

      expect(new Set(answers).size).toBe(answers.length);
    });
  });

  describe('Semantic evaluation criteria', () => {
    it('defines expected themes for every case', () => {
      for (const testCase of evaluationCases) {
        expect(testCase.expectedThemes.length).toBeGreaterThan(0);

        for (const theme of testCase.expectedThemes) {
          expect(theme.trim()).not.toBe('');
        }
      }
    });

    it('does not duplicate expected themes within a case', () => {
      for (const testCase of evaluationCases) {
        const themes = testCase.expectedThemes.map((theme) => theme.toLowerCase().trim());

        expect(new Set(themes).size).toBe(themes.length);
      }
    });

    it('includes explicit exclusions for conflicting preferences', () => {
      const cases = evaluationCases.filter(
        (testCase) => testCase.scenario === 'conflicting-preferences',
      );

      expect(cases).toHaveLength(3);

      for (const testCase of cases) {
        expect(testCase.exclusions.length).toBeGreaterThan(0);
      }
    });

    it('does not invent exclusions for other scenarios', () => {
      const cases = evaluationCases.filter(
        (testCase) => testCase.scenario !== 'conflicting-preferences',
      );

      for (const testCase of cases) {
        expect(testCase.exclusions).toEqual([]);
      }
    });
  });

  describe('Human-reviewed movie labels', () => {
    it('provides relevance-label arrays for every case', () => {
      for (const testCase of evaluationCases) {
        expect(Array.isArray(testCase.relevantMovieIds)).toBe(true);
        expect(Array.isArray(testCase.irrelevantMovieIds)).toBe(true);
      }
    });

    it('does not contain duplicate movie IDs within labels', () => {
      for (const testCase of evaluationCases) {
        expect(new Set(testCase.relevantMovieIds).size).toBe(testCase.relevantMovieIds.length);

        expect(new Set(testCase.irrelevantMovieIds).size).toBe(testCase.irrelevantMovieIds.length);
      }
    });

    it('never labels the same movie as relevant and irrelevant', () => {
      for (const testCase of evaluationCases) {
        const relevant = new Set(testCase.relevantMovieIds);

        for (const movieId of testCase.irrelevantMovieIds) {
          expect(relevant.has(movieId)).toBe(false);
        }
      }
    });

    it('does not contain empty movie identifiers', () => {
      for (const testCase of evaluationCases) {
        const ids = [...testCase.relevantMovieIds, ...testCase.irrelevantMovieIds];

        for (const id of ids) {
          expect(id.trim()).not.toBe('');
        }
      }
    });
  });

  describe('Fixture stability', () => {
    it('preserves the original evaluation data', () => {
      const original = structuredClone(evaluationCases);

      expect(evaluationCases).toEqual(original);
    });

    it('maintains the expected evaluation case structure', () => {
      for (const testCase of evaluationCases) {
        expect(testCase).toEqual(
          expect.objectContaining({
            id: expect.any(String),
            scenario: expect.any(String),
            answers: expect.any(Object),
            expectedThemes: expect.any(Array),
            exclusions: expect.any(Array),
            relevantMovieIds: expect.any(Array),
            irrelevantMovieIds: expect.any(Array),
          } satisfies Partial<EvaluationCase>),
        );
      }
    });
  });
});
