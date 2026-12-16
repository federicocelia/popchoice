import { describe, expect, it } from 'vitest';
import type { Answer } from '@popchoice/contracts';

import { extractConstraints } from './constraints.js';

const availableGenres = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Horror',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Thriller',
] as const;

const defaultAnswers: Answer = {
  favoriteMovieAndWhy: 'I love Interstellar because of its exploration and emotional storytelling.',
  releasePreference: 'Any release year',
  moodPreference: 'Something emotional and thoughtful.',
};

function extract(overrides: Partial<Answer> = {}, genres: readonly string[] = availableGenres) {
  return extractConstraints(
    {
      ...defaultAnswers,
      ...overrides,
    },
    genres,
  );
}

describe('Constraint extraction', () => {
  describe('Release preferences', () => {
    it('accepts any release year', () => {
      const result = extract();

      expect(result.hard.release).toBeNull();
      expect(result.soft.release).toBeNull();
      expect(result.issues).toEqual([]);
    });

    it.each(['Any release year', 'Any year', 'No preference', "Doesn't matter"])(
      'recognizes unrestricted preference: %s',
      (value) => {
        const result = extract({
          releasePreference: value,
        });

        expect(result.hard.release).toBeNull();
        expect(result.soft.release).toBeNull();
        expect(result.issues).toEqual([]);
      },
    );

    it('extracts an exclusive lower boundary', () => {
      const result = extract({
        releasePreference: 'After 2015',
      });

      expect(result.hard.release).toEqual({
        operator: 'after',
        year: 2015,
        inclusive: false,
      });
    });

    it('extracts an exclusive upper boundary', () => {
      const result = extract({
        releasePreference: 'Before 2000',
      });

      expect(result.hard.release).toEqual({
        operator: 'before',
        year: 2000,
        inclusive: false,
      });
    });

    it('extracts an inclusive lower boundary', () => {
      const result = extract({
        releasePreference: 'From 2010 onwards',
      });

      expect(result.hard.release).toEqual({
        operator: 'after',
        year: 2010,
        inclusive: true,
      });
    });

    it('supports the alternative onward spelling', () => {
      const result = extract({
        releasePreference: 'From 2010 onward',
      });

      expect(result.hard.release).toEqual({
        operator: 'after',
        year: 2010,
        inclusive: true,
      });
    });

    it('extracts an exact release year', () => {
      const result = extract({
        releasePreference: 'Released in 1999',
      });

      expect(result.hard.release).toEqual({
        operator: 'exact',
        year: 1999,
        inclusive: true,
      });
    });

    it('extracts a valid release range', () => {
      const result = extract({
        releasePreference: 'Between 1990 and 2000',
      });

      expect(result.hard.release).toEqual({
        operator: 'range',
        minYear: 1990,
        maxYear: 2000,
      });
    });

    it('accepts equal endpoints in a release range', () => {
      const result = extract({
        releasePreference: 'Between 2000 and 2000',
      });

      expect(result.hard.release).toEqual({
        operator: 'range',
        minYear: 2000,
        maxYear: 2000,
      });
    });

    it('rejects reversed release ranges', () => {
      const result = extract({
        releasePreference: 'Between 2020 and 1990',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'unsupported',
            field: 'releasePreference',
          }),
        ]),
      );
    });

    it.each([
      'After 1800',
      'Before 2200',
      'Released in 1500',
      'Between 1800 and 2020',
      'Between 1990 and 2200',
    ])('rejects unsupported release years: %s', (value) => {
      const result = extract({
        releasePreference: value,
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'unsupported',
            field: 'releasePreference',
          }),
        ]),
      );
    });

    it('does not invent a boundary from vague language', () => {
      const result = extract({
        releasePreference: 'Something recent',
      });

      expect(result.hard.release).toBeNull();
      expect(result.soft.release).toBe('Something recent');
      expect(result.issues).toEqual([]);
    });

    it('preserves vague preferences after whitespace normalization', () => {
      const result = extract({
        releasePreference: '  Something   fairly   recent  ',
      });

      expect(result.soft.release).toBe('Something fairly recent');
    });

    it('does not guess an ambiguous year', () => {
      const result = extract({
        releasePreference: 'Around 2005',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
            field: 'releasePreference',
          }),
        ]),
      );
    });

    it('detects contradictory compound boundaries', () => {
      const result = extract({
        releasePreference: 'After 2020 but before 2010',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'conflicting',
            field: 'releasePreference',
          }),
        ]),
      );
    });

    it('detects compound boundaries with no integer year between them', () => {
      const result = extract({
        releasePreference: 'After 2010 but before 2011',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'conflicting',
          }),
        ]),
      );
    });

    it('does not label compatible compound boundaries as conflicting', () => {
      const result = extract({
        releasePreference: 'After 2010 but before 2020',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
          }),
        ]),
      );

      expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
    });

    it.each(['After 1800 but before 2020', 'After 2010 but before 2200'])(
      'rejects invalid compound boundaries: %s',
      (value) => {
        const result = extract({
          releasePreference: value,
        });

        expect(result.hard.release).toBeNull();

        expect(result.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'unsupported',
            }),
          ]),
        );
      },
    );

    it('does not enforce unsupported release expressions', () => {
      const result = extract({
        releasePreference: 'Only movies from the early 2000s',
      });

      expect(result.hard.release).toBeNull();

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
          }),
        ]),
      );
    });

    it('normalizes capitalization', () => {
      const result = extract({
        releasePreference: 'AFTER 2015',
      });

      expect(result.hard.release).toEqual({
        operator: 'after',
        year: 2015,
        inclusive: false,
      });
    });
  });

  describe('Catalogue genre normalization', () => {
    it('recognizes catalogue genres', () => {
      const result = extract({
        moodPreference: 'No Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('supports genres not present in a hardcoded list', () => {
      const result = extract(
        {
          moodPreference: 'No Experimental movies.',
        },
        ['Experimental', 'Drama'],
      );

      expect(result.hard.excludedGenres).toEqual(['Experimental']);
    });

    it('matches genre names case-insensitively', () => {
      const result = extract({
        moodPreference: 'No HORROR movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('recognizes multi-word genres', () => {
      const result = extract({
        moodPreference: 'No Science Fiction movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Science Fiction']);
    });

    it('ignores empty catalogue genres', () => {
      const result = extract(
        {
          moodPreference: 'No Horror movies.',
        },
        ['', '  ', 'Horror'],
      );

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('deduplicates catalogue genres case-insensitively', () => {
      const result = extract(
        {
          moodPreference: 'No Horror movies.',
        },
        ['Horror', 'horror', ' HORROR ', 'Drama'],
      );

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('preserves the canonical catalogue genre name', () => {
      const result = extract(
        {
          moodPreference: 'No science fiction movies.',
        },
        ['Science Fiction'],
      );

      expect(result.hard.excludedGenres).toEqual(['Science Fiction']);
    });

    it('handles an empty catalogue', () => {
      const result = extract(
        {
          moodPreference: 'No Horror movies.',
        },
        [],
      );

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('rejects a non-array catalogue vocabulary', () => {
      expect(() => extractConstraints(defaultAnswers, null as unknown as string[])).toThrow(
        TypeError,
      );
    });

    it('rejects non-string catalogue values', () => {
      expect(() =>
        extractConstraints(defaultAnswers, ['Horror', 123] as unknown as string[]),
      ).toThrow(TypeError);
    });

    it('does not mutate frozen catalogue input', () => {
      const genres = Object.freeze(['Science Fiction', 'Drama', 'Horror']);

      expect(() => extractConstraints(defaultAnswers, genres)).not.toThrow();

      expect(genres).toEqual(['Science Fiction', 'Drama', 'Horror']);
    });

    it('escapes regex-special characters in catalogue names', () => {
      const result = extract(
        {
          moodPreference: 'No Sci-Fi (Experimental) movies.',
        },
        ['Sci-Fi (Experimental)', 'Drama'],
      );

      expect(result.hard.excludedGenres).toEqual(['Sci-Fi (Experimental)']);
    });

    it('does not invent unsupported genres', () => {
      const result = extract(
        {
          moodPreference: 'No ImaginaryGenre movies.',
        },
        ['Drama', 'Horror'],
      );

      expect(result.hard.excludedGenres).toEqual([]);
    });
  });

  describe('Explicit genre exclusions', () => {
    it('does not interpret negated want as a positive genre request', () => {
      const result = extract({
        moodPreference: "I don't want Horror movies.",
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);

      expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
    });

    it('preserves genuine positive and negative genre conflicts', () => {
      const result = extract({
        moodPreference: 'I want Horror movies, but no Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual([]);

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'conflicting',
            field: 'moodPreference',
          }),
        ]),
      );
    });
    it.each([
      'No Horror movies.',
      'Avoid Horror movies.',
      'Without Horror movies.',
      "I don't want Horror movies.",
      'I do not want Horror movies.',
    ])('recognizes explicit exclusion: %s', (value) => {
      const result = extract({
        moodPreference: value,
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('extracts multiple explicit exclusions', () => {
      const result = extract({
        moodPreference: 'Avoid Horror movies. No Action movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Action', 'Horror']);
    });

    it('deduplicates repeated exclusions', () => {
      const result = extract({
        moodPreference: 'No Horror movies. Avoid Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);
    });

    it('returns exclusions in deterministic order', () => {
      const result = extract({
        moodPreference: 'No Thriller movies. No Action movies. No Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Action', 'Horror', 'Thriller']);
    });

    it('does not interpret positive genre mentions as exclusions', () => {
      const result = extract({
        moodPreference: 'I want Science Fiction movies.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('does not convert subjective descriptions into genre exclusions', () => {
      const result = extract({
        moodPreference: 'Nothing too frightening or disturbing.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('does not interpret uncertainty as exclusion', () => {
      const result = extract({
        moodPreference: 'I am not sure about Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('does not interpret ordinary genre mentions as exclusions', () => {
      const result = extract({
        moodPreference: 'Something mysterious like a Horror movie.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });
  });

  describe('Historical versus current preferences', () => {
    it('preserves current exclusions despite historical enjoyment', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I love Horror movies because of their psychological tension.',
        moodPreference: 'Tonight I want something relaxing. No Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);

      expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
    });

    it('does not treat historical enjoyment as an exclusion', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I love Horror movies.',
        moodPreference: 'Something peaceful and thoughtful.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('preserves historical negative preferences as soft signals', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I do not want Horror movies.',
        moodPreference: 'Something thoughtful.',
      });

      expect(result.hard.excludedGenres).toEqual([]);

      expect(result.soft.content).toContain('Historical negative preference: Horror.');
    });

    it('does not duplicate historical soft preferences', () => {
      const result = extract({
        favoriteMovieAndWhy: 'No Horror movies. Avoid Horror movies.',
      });

      expect(result.soft.content).toEqual(['Historical negative preference: Horror.']);
    });

    it('does not duplicate historical exclusions already enforced currently', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I do not want Horror movies.',
        moodPreference: 'No Horror movies tonight.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);

      expect(result.soft.content).not.toContain('Historical negative preference: Horror.');
    });

    it('reports genuinely conflicting current instructions', () => {
      const result = extract({
        moodPreference: 'I want Horror movies, but no Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual([]);

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'conflicting',
            field: 'moodPreference',
          }),
        ]),
      );
    });

    it('does not report historical enjoyment as a current conflict', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I enjoy Horror movies.',
        moodPreference: 'No Horror movies tonight.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);

      expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
    });
  });

  describe('Negation and ambiguity', () => {
    describe('Independent positive and negative preferences', () => {
      it('preserves an exclusion alongside a different positive preference', () => {
        const result = extract({
          moodPreference: 'No Horror movies, but I want Action movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror']);

        expect(result.issues).toEqual([]);
      });

      it('preserves independent preferences connected by and', () => {
        const result = extract({
          moodPreference: 'No Horror movies and I want Action movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror']);

        expect(result.issues).toEqual([]);
      });

      it('preserves independent preferences in separate sentences', () => {
        const result = extract({
          moodPreference: 'No Horror movies. I want Action movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror']);

        expect(result.issues).toEqual([]);
      });

      it('preserves multiple independent exclusions and a positive preference', () => {
        const result = extract({
          moodPreference: 'No Horror movies. Avoid Thriller movies. I want Comedy movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror', 'Thriller']);

        expect(result.issues).toEqual([]);
      });

      it('does not treat different genres as conflicting', () => {
        const result = extract({
          moodPreference: 'I want Drama movies, but no Horror movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror']);

        expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
      });

      it('preserves an independent exclusion after a conditional preference', () => {
        const result = extract({
          moodPreference: 'No Horror unless it is mild. No Action movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Action']);

        expect(result.hard.excludedGenres).not.toContain('Horror');

        expect(result.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'ambiguous',
              field: 'moodPreference',
            }),
          ]),
        );
      });

      it('does not let historical enjoyment override current exclusions', () => {
        const result = extract({
          favoriteMovieAndWhy: 'I love Horror and Action movies because they are exciting.',
          moodPreference: 'No Horror movies. I want Action movies.',
        });

        expect(result.hard.excludedGenres).toEqual(['Horror']);

        expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
      });
    });
    it.each([
      "No Horror, unless it's psychological Horror.",
      'No Horror except psychological Horror.',
      'No Horror unless it is mild.',
    ])('does not enforce conditional exclusions: %s', (moodPreference) => {
      const result = extract({ moodPreference });

      expect(result.hard.excludedGenres).not.toContain('Horror');

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
            field: 'moodPreference',
          }),
        ]),
      );
    });

    it('does not interpret double negation as exclusion', () => {
      const result = extract({
        moodPreference: "I don't dislike Horror.",
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('does not invent exclusions from subjective descriptions', () => {
      const result = extract({
        moodPreference: 'I want Horror movies, but nothing frightening.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('does not partially enforce unsupported compound exclusions', () => {
      const result = extract({
        moodPreference: 'No Action or Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual([]);

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
            field: 'moodPreference',
          }),
        ]),
      );
    });
    it('does not reverse nested negation', () => {
      const result = extract({
        moodPreference: "I don't want a movie without Horror.",
      });

      expect(result.hard.excludedGenres).not.toContain('Horror');

      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'ambiguous',
            field: 'moodPreference',
          }),
        ]),
      );
    });

    it('does not interpret nested negation as a hard exclusion', () => {
      const result = extract({
        moodPreference: 'I do not want a film without Horror.',
      });

      expect(result.hard.excludedGenres).toEqual([]);
    });

    it('preserves an independent exclusion after a nested negation', () => {
      const result = extract({
        moodPreference: "I don't want a movie without Horror. No Action movies.",
      });

      expect(result.hard.excludedGenres).toEqual(['Action']);
    });

    it('does not confuse different genre instructions', () => {
      const result = extract({
        moodPreference: 'I want Drama movies. No Horror movies.',
      });

      expect(result.hard.excludedGenres).toEqual(['Horror']);

      expect(result.issues.some((issue) => issue.type === 'conflicting')).toBe(false);
    });
  });

  describe('Validation and runtime safety', () => {
    it('rejects empty questionnaire fields', () => {
      expect(() =>
        extract({
          moodPreference: '',
        }),
      ).toThrow();
    });

    it('rejects oversized questionnaire fields', () => {
      expect(() =>
        extract({
          moodPreference: 'x'.repeat(501),
        }),
      ).toThrow();
    });

    it('rejects unexpected questionnaire properties', () => {
      const invalidAnswers = {
        ...defaultAnswers,
        unexpected: 'value',
      };

      expect(() => extractConstraints(invalidAnswers, availableGenres)).toThrow();
    });

    it('does not mutate questionnaire input', () => {
      const answers = structuredClone(defaultAnswers);
      const original = structuredClone(answers);

      extractConstraints(answers, availableGenres);

      expect(answers).toEqual(original);
    });

    it('produces deterministic results', () => {
      const answers = {
        ...defaultAnswers,
        releasePreference: 'After 2015',
        moodPreference: 'No Horror movies.',
      };

      const first = extractConstraints(answers, availableGenres);

      const second = extractConstraints(answers, availableGenres);

      expect(first).toEqual(second);
    });

    it('explains every extracted hard constraint', () => {
      const result = extract({
        releasePreference: 'After 2015',
        moodPreference: 'No Horror movies.',
      });

      expect(result.explanations).toEqual(
        expect.arrayContaining([
          expect.stringContaining('release requirement'),
          expect.stringContaining('Horror'),
        ]),
      );
    });

    it('does not produce hard constraints from unrelated text', () => {
      const result = extract({
        favoriteMovieAndWhy: 'I enjoy stories about discovery and friendship.',
        releasePreference: 'Something timeless',
        moodPreference: 'Warm and thoughtful.',
      });

      expect(result.hard).toEqual({
        release: null,
        excludedGenres: [],
      });

      expect(result.soft.release).toBe('Something timeless');
    });
  });
});
