import { createHash } from 'node:crypto';

export type SemanticMovie = {
  title: string;
  description: string;
  genres: string[];
};

export type MovieSemanticContent = {
  text: string;
  contentHash: string;
};

export function buildMovieSemanticContent(movie: SemanticMovie): MovieSemanticContent {
  const title = movie.title.trim();
  const description = movie.description.trim();

  if (!description) {
    throw new Error('Movie description is required');
  }

  const genres = [...new Set(movie.genres.map((genre) => genre.trim()).filter(Boolean))].sort();

  const text = [`Title: ${title}`, `Genres: ${genres.join(', ')}`, `Overview: ${description}`].join(
    '\n',
  );

  const contentHash = createHash('sha256').update(text, 'utf8').digest('hex');

  return {
    text,
    contentHash,
  };
}
