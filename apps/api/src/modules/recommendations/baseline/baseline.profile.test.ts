import { describe, expect, it } from 'vitest';

import { buildBaselineSearchProfile, type BaselineProfileMovie } from './baseline.profile.js';

function createMovie(overrides: Partial<BaselineProfileMovie> = {}): BaselineProfileMovie {
  return {
    title: 'Interstellar',
    description: 'A family story about space exploration and scientific discovery.',
    genres: ['Science Fiction', 'Drama'],
    rating: 8.6,
    ...overrides,
  };
}

describe('Baseline search profile generation', () => {
  describe('Genre normalization', () => {
    it('normalizes genres case-insensitively', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          genres: ['Horror', 'horror', ' HORROR ', 'Drama'],
        }),
      );

      expect(result.genres).toEqual(['drama', 'horror']);
    });

    it('ignores empty genre names', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          genres: ['', ' ', 'Drama'],
        }),
      );

      expect(result.genres).toEqual(['drama']);
    });

    it('accepts movies without genres', () => {
      const result = buildBaselineSearchProfile(createMovie({ genres: [] }));

      expect(result.genres).toEqual([]);
    });

    it('rejects malformed genre arrays', () => {
      expect(() =>
        buildBaselineSearchProfile(
          createMovie({
            genres: null as unknown as string[],
          }),
        ),
      ).toThrow('Invalid movie genres');
    });

    it('rejects excessive genre collections', () => {
      expect(() =>
        buildBaselineSearchProfile(
          createMovie({
            genres: Array.from({ length: 51 }, (_, index) => `Genre ${index}`),
          }),
        ),
      ).toThrow('Invalid movie genres');
    });

    it('rejects non-string genre values', () => {
      expect(() =>
        buildBaselineSearchProfile(
          createMovie({
            genres: ['Drama', 123] as unknown as string[],
          }),
        ),
      ).toThrow('Invalid movie genre');
    });
  });

  describe('Theme classification', () => {
    it('recognizes space exploration and family themes', () => {
      const result = buildBaselineSearchProfile(createMovie());

      expect(result.themes).toEqual(['exploration', 'family', 'space']);
    });

    it('recognizes mystery and investigation', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'A detective investigates a mysterious disappearance.',
        }),
      );

      expect(result.themes).toContain('mystery');
    });

    it('recognizes survival themes', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'A stranded explorer struggles to survive.',
        }),
      );

      expect(result.themes).toContain('survival');
    });

    it('recognizes friendship', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'Two friends discover the importance of companionship.',
        }),
      );

      expect(result.themes).toContain('friendship');
    });

    it('recognizes romance', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'Two strangers fall in love during an unexpected journey.',
        }),
      );

      expect(result.themes).toContain('romance');
    });

    it('recognizes identity themes', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'A philosophical story about identity and self-discovery.',
        }),
      );

      expect(result.themes).toContain('identity');
    });

    it('does not invent themes without evidence', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          title: 'Untitled',
          description: 'An ordinary day in a quiet town.',
        }),
      );

      expect(result.themes).toEqual([]);
    });

    it('does not match words embedded inside unrelated words', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          title: 'Untitled',
          description: 'A spaceship-shaped decoration.',
        }),
      );

      expect(result.themes).not.toContain('space');
    });
  });

  describe('Mood classification', () => {
    it.each([
      ['A heartfelt emotional story.', 'emotional'],
      ['An uplifting and inspiring adventure.', 'uplifting'],
      ['A tense and suspenseful mystery.', 'suspenseful'],
      ['A funny and humorous comedy.', 'humorous'],
      ['A thoughtful and philosophical story.', 'thoughtful'],
    ])('recognizes %s', (description, expected) => {
      const result = buildBaselineSearchProfile(createMovie({ description }));

      expect(result.moods).toContain(expected);
    });

    it('does not infer mood from genre alone', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          title: 'Untitled',
          description: 'An ordinary story.',
          genres: ['Horror', 'Comedy'],
        }),
      );

      expect(result.moods).toEqual([]);
    });

    it('does not invent mood tags from unrelated text', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          title: 'Untitled',
          description: 'A person travels to a nearby town.',
        }),
      );

      expect(result.moods).toEqual([]);
    });
  });

  describe('Quality score', () => {
    it('normalizes valid ratings', () => {
      expect(buildBaselineSearchProfile(createMovie()).qualityScore).toBe(0.86);
    });

    it('accepts rating boundaries', () => {
      expect(buildBaselineSearchProfile(createMovie({ rating: 0 })).qualityScore).toBe(0);

      expect(buildBaselineSearchProfile(createMovie({ rating: 10 })).qualityScore).toBe(1);
    });

    it.each([null, NaN, Infinity, -Infinity, -1, 11])('handles invalid rating %s', (rating) => {
      expect(buildBaselineSearchProfile(createMovie({ rating })).qualityScore).toBe(0);
    });
  });

  describe('Runtime safety and reproducibility', () => {
    it('rejects empty titles', () => {
      expect(() => buildBaselineSearchProfile(createMovie({ title: ' ' }))).toThrow(
        'Invalid movie text',
      );
    });

    it('rejects empty descriptions', () => {
      expect(() => buildBaselineSearchProfile(createMovie({ description: ' ' }))).toThrow(
        'Invalid movie text',
      );
    });

    it('rejects oversized descriptions', () => {
      expect(() =>
        buildBaselineSearchProfile(
          createMovie({
            description: 'x'.repeat(10_001),
          }),
        ),
      ).toThrow('Invalid movie text');
    });

    it('rejects malformed movie metadata', () => {
      expect(() => buildBaselineSearchProfile(null as unknown as BaselineProfileMovie)).toThrow(
        'Invalid movie metadata',
      );
    });

    it('produces identical results for identical inputs', () => {
      const movie = createMovie();

      expect(buildBaselineSearchProfile(movie)).toEqual(buildBaselineSearchProfile(movie));
    });

    it('does not mutate movie metadata', () => {
      const movie = Object.freeze({
        title: 'Interstellar',
        description: 'A family story about space exploration.',
        genres: Object.freeze(['Science Fiction', 'Drama']),
        rating: 8.6,
      });

      const original = structuredClone(movie);

      buildBaselineSearchProfile(movie);

      expect(movie).toEqual(original);
    });

    it('returns deterministic, sorted tags', () => {
      const result = buildBaselineSearchProfile(
        createMovie({
          description: 'A heartfelt family story about space exploration and mystery.',
        }),
      );

      expect(result.themes).toEqual([...result.themes].sort());

      expect(result.moods).toEqual([...result.moods].sort());
    });
  });
});
