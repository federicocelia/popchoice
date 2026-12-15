import { describe, expect, it } from 'vitest';

import { buildSemanticIntent } from './intent.js';

import type { Answer } from '@popchoice/contracts';

const validAnswers: Answer = {
  favoriteMovieAndWhy:
    'I love Interstellar because of its emotional story and family relationships.',
  releasePreference: 'Modern movies',
  moodPreference: 'Something emotional and thought-provoking',
};

function createAnswers(overrides: Partial<Answer> = {}): Answer {
  return {
    ...validAnswers,
    ...overrides,
  };
}

describe('buildSemanticIntent', () => {
  describe('semantic representation', () => {
    it('creates a semantic query from the favorite movie and desired mood', () => {
      const result = buildSemanticIntent(validAnswers);

      expect(result).toEqual({
        semanticQuery:
          'Favorite movie and reasons: I love Interstellar because of its emotional story and family relationships.\n' +
          'Desired mood: Something emotional and thought-provoking',

        releasePreference: 'Modern movies',
      });
    });

    it('preserves themes described by the user', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: 'I enjoy stories about isolation, survival, and human connection.',
        }),
      );

      expect(result.semanticQuery).toContain('isolation, survival, and human connection');
    });

    it('preserves emotional preferences', () => {
      const result = buildSemanticIntent(
        createAnswers({
          moodPreference: 'Something melancholic but ultimately hopeful',
        }),
      );

      expect(result.semanticQuery).toContain('Something melancholic but ultimately hopeful');
    });

    it('preserves negation without reversing its meaning', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: 'I enjoy horror, but I do not want anything frightening tonight.',
          moodPreference: 'Something relaxing, not disturbing',
        }),
      );

      expect(result.semanticQuery).toContain('do not want anything frightening');

      expect(result.semanticQuery).toContain('not disturbing');
    });

    it('preserves conflicting preferences without inventing a resolution', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: 'I love intense psychological thrillers.',
          moodPreference: 'I want something lighthearted and relaxing.',
        }),
      );

      expect(result.semanticQuery).toContain('intense psychological thrillers');

      expect(result.semanticQuery).toContain('lighthearted and relaxing');
    });

    it('preserves title-only input without inventing reasons', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: 'The Matrix',
        }),
      );

      expect(result.semanticQuery).toContain('Favorite movie and reasons: The Matrix');

      expect(result.semanticQuery).not.toContain('simulation');
    });

    it('preserves Unicode and multilingual input', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: 'Me encanta Amélie por su imaginación y alegría. 千と千尋',
          moodPreference: 'Algo mágico y emocionante 🎬',
        }),
      );

      expect(result.semanticQuery).toContain(
        'Me encanta Amélie por su imaginación y alegría. 千と千尋',
      );

      expect(result.semanticQuery).toContain('Algo mágico y emocionante 🎬');
    });
  });

  describe('release preference separation', () => {
    it('keeps release preference separate from semantic text', () => {
      const result = buildSemanticIntent(validAnswers);

      expect(result.releasePreference).toBe('Modern movies');

      expect(result.semanticQuery).not.toContain('Modern movies');
    });

    it('preserves the release preference without interpreting it', () => {
      const result = buildSemanticIntent(
        createAnswers({
          releasePreference: 'Anything from the 1980s or earlier',
        }),
      );

      expect(result.releasePreference).toBe('Anything from the 1980s or earlier');
    });
  });

  describe('normalization and stability', () => {
    it('removes surrounding whitespace from answers', () => {
      const result = buildSemanticIntent(
        createAnswers({
          favoriteMovieAndWhy: '  I enjoy emotional stories.  ',
          moodPreference: '  Something uplifting.  ',
          releasePreference: '  Any decade  ',
        }),
      );

      expect(result).toEqual({
        semanticQuery:
          'Favorite movie and reasons: I enjoy emotional stories.\n' +
          'Desired mood: Something uplifting.',

        releasePreference: 'Any decade',
      });
    });

    it('returns identical results for identical inputs', () => {
      const first = buildSemanticIntent(validAnswers);
      const second = buildSemanticIntent(validAnswers);

      expect(first).toEqual(second);
    });

    it('does not mutate the original answers', () => {
      const answers = createAnswers({
        favoriteMovieAndWhy: '  I love adventure movies.  ',
      });

      const original = structuredClone(answers);

      buildSemanticIntent(answers);

      expect(answers).toEqual(original);
    });
  });

  describe('validation', () => {
    it('rejects an empty favorite movie answer', () => {
      expect(() =>
        buildSemanticIntent(
          createAnswers({
            favoriteMovieAndWhy: '',
          }),
        ),
      ).toThrow();
    });

    it('rejects an empty mood preference', () => {
      expect(() =>
        buildSemanticIntent(
          createAnswers({
            moodPreference: '',
          }),
        ),
      ).toThrow();
    });

    it('rejects an empty release preference', () => {
      expect(() =>
        buildSemanticIntent(
          createAnswers({
            releasePreference: '',
          }),
        ),
      ).toThrow();
    });
  });
});
