import { describe, expect, it } from 'vitest';

import { buildMovieSemanticContent, type SemanticMovie } from './movie-semantic-text.js';

const validMovie: SemanticMovie = {
  title: 'Interstellar',
  description: 'A team of explorers travels beyond Earth to find a new home for humanity.',
  genres: ['Science Fiction', 'Adventure', 'Drama'],
};

describe('buildMovieSemanticContent', () => {
  it('builds inspectable semantic text', () => {
    const result = buildMovieSemanticContent(validMovie);

    expect(result.text).toBe(
      'Title: Interstellar\n' +
        'Genres: Adventure, Drama, Science Fiction\n' +
        'Overview: A team of explorers travels beyond Earth to find a new home for humanity.',
    );

    expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects missing or whitespace-only descriptions', () => {
    expect(() =>
      buildMovieSemanticContent({
        ...validMovie,
        description: '   ',
      }),
    ).toThrow('Movie description is required');
  });

  it('preserves Unicode and multilingual text', () => {
    const result = buildMovieSemanticContent({
      title: 'Amélie',
      description: 'Una historia sobre alegría, imaginación y conexión. 千と千尋',
      genres: ['Romance', 'Comédie'],
    });

    expect(result.text).toContain('Amélie');
    expect(result.text).toContain('alegría');
    expect(result.text).toContain('千と千尋');
  });

  it('produces stable hashes for identical content', () => {
    const first = buildMovieSemanticContent(validMovie);
    const second = buildMovieSemanticContent(validMovie);

    expect(first).toEqual(second);
  });

  it('normalizes genre order and duplicates', () => {
    const first = buildMovieSemanticContent(validMovie);

    const second = buildMovieSemanticContent({
      ...validMovie,
      genres: ['Drama', 'Science Fiction', 'Adventure', 'Drama'],
    });

    expect(first).toEqual(second);
  });

  it('changes the hash when the overview changes', () => {
    const original = buildMovieSemanticContent(validMovie);

    const updated = buildMovieSemanticContent({
      ...validMovie,
      description: 'A different story about exploration and survival.',
    });

    expect(updated.contentHash).not.toBe(original.contentHash);
  });

  it('changes the hash when meaningful genres change', () => {
    const original = buildMovieSemanticContent(validMovie);

    const updated = buildMovieSemanticContent({
      ...validMovie,
      genres: ['Horror', 'Mystery'],
    });

    expect(updated.contentHash).not.toBe(original.contentHash);
  });

  it('does not include unrelated metadata', () => {
    const result = buildMovieSemanticContent({
      ...validMovie,
      posterUrl: 'unused',
      rating: 8.5,
      runtime: '169 min',
    } as SemanticMovie);

    expect(result.text).not.toContain('posterUrl');
    expect(result.text).not.toContain('8.5');
    expect(result.text).not.toContain('169 min');
  });

  it('does not mutate the original movie', () => {
    const movie = structuredClone(validMovie);

    buildMovieSemanticContent(movie);

    expect(movie).toEqual(validMovie);
  });
});
