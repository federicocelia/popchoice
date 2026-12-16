export type BaselineProfileMovie = {
  title: string;
  description: string;
  genres: readonly string[];
  rating: number | null;
};

export type BaselineSearchProfile = {
  genres: string[];
  themes: string[];
  moods: string[];
  qualityScore: number;
};

const MAX_TEXT_LENGTH = 10_000;
const MAX_GENRES = 50;
const MAX_TAGS = 16;

const THEME_PATTERNS = {
  space: [/\bspace\b/i, /\bplanet(?:s)?\b/i, /\bgalax(?:y|ies)\b/i, /\bastronaut(?:s)?\b/i],
  exploration: [
    /\bexplor(?:e|es|ed|ing|ation)\b/i,
    /\bdiscover(?:y|ies|ed|ing)?\b/i,
    /\bexpedition(?:s)?\b/i,
  ],
  family: [/\bfamil(?:y|ies)\b/i, /\bparent(?:s)?\b/i, /\bsibling(?:s)?\b/i],
  mystery: [
    /\bmyster(?:y|ies|ious)\b/i,
    /\binvestigat(?:e|es|ed|ing|ion)\b/i,
    /\bdetective(?:s)?\b/i,
  ],
  survival: [/\bsurviv(?:e|es|ed|ing|al)\b/i, /\brescue\b/i, /\bstranded\b/i],
  friendship: [/\bfriend(?:s|ship)?\b/i, /\bcompanionship\b/i],
  romance: [/\bromanc(?:e|es|ing)\b/i, /\bfall(?:s|ing)? in love\b/i],
  identity: [/\bidentit(?:y|ies)\b/i, /\bself-discovery\b/i],
} as const;

const MOOD_PATTERNS = {
  emotional: [/\bemotional\b/i, /\bheartfelt\b/i, /\bmoving\b/i],
  uplifting: [/\buplifting\b/i, /\bhopeful\b/i, /\binspiring\b/i],
  suspenseful: [/\bsuspense(?:ful)?\b/i, /\btense\b/i, /\bthrilling\b/i],
  humorous: [/\bhumou?r(?:ous)?\b/i, /\bfunny\b/i, /\bcomedic\b/i],
  thoughtful: [/\bthought-provoking\b/i, /\bphilosophical\b/i, /\breflective\b/i],
} as const;

function normalizeGenres(genres: readonly string[]): string[] {
  if (!Array.isArray(genres) || genres.length > MAX_GENRES) {
    throw new Error('Invalid movie genres');
  }

  const unique = new Set<string>();

  for (const genre of genres) {
    if (typeof genre !== 'string') {
      throw new Error('Invalid movie genre');
    }

    const normalized = genre.trim().toLowerCase();

    if (normalized) {
      unique.add(normalized);
    }
  }

  return [...unique].sort();
}

function extractTags(text: string, patterns: Record<string, readonly RegExp[]>): string[] {
  const tags: string[] = [];

  for (const [tag, expressions] of Object.entries(patterns)) {
    if (expressions.some((expression) => expression.test(text))) {
      tags.push(tag);
    }

    if (tags.length >= MAX_TAGS) {
      break;
    }
  }

  return tags.sort();
}

function normalizeQualityScore(rating: number | null): number {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10) {
    return 0;
  }

  return rating / 10;
}

/**
 * Creates deterministic search metadata from local movie fields.
 *
 * Classification is conservative and based only on supported
 * vocabulary matches.
 *
 * This function performs no I/O and does not mutate its input.
 */
export function buildBaselineSearchProfile(movie: BaselineProfileMovie): BaselineSearchProfile {
  if (!movie || typeof movie.title !== 'string' || typeof movie.description !== 'string') {
    throw new Error('Invalid movie metadata');
  }

  const title = movie.title.trim();
  const description = movie.description.trim();

  if (
    !title ||
    !description ||
    title.length > MAX_TEXT_LENGTH ||
    description.length > MAX_TEXT_LENGTH
  ) {
    throw new Error('Invalid movie text');
  }

  const text = `${title}\n${description}`;

  return {
    genres: normalizeGenres(movie.genres),
    themes: extractTags(text, THEME_PATTERNS),
    moods: extractTags(text, MOOD_PATTERNS),
    qualityScore: normalizeQualityScore(movie.rating),
  };
}
