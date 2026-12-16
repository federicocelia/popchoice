import { answerSchema, type Answer } from '@popchoice/contracts';

export type ReleaseConstraint =
  | {
      operator: 'before' | 'after' | 'exact';
      year: number;
      inclusive: boolean;
    }
  | {
      operator: 'range';
      minYear: number;
      maxYear: number;
    };

export type HardConstraints = {
  release: ReleaseConstraint | null;
  excludedGenres: string[];
};

export type SoftPreferences = {
  release: string | null;
  content: string[];
};

export type ConstraintIssue = {
  type: 'ambiguous' | 'conflicting' | 'unsupported';
  field: 'releasePreference' | 'favoriteMovieAndWhy' | 'moodPreference';
  explanation: string;
};

export type ExtractedConstraints = {
  hard: HardConstraints;
  soft: SoftPreferences;
  issues: ConstraintIssue[];
  explanations: string[];
};

type ParsedRelease = {
  constraint: ReleaseConstraint | null;
  issue: ConstraintIssue | null;
  soft: string | null;
};

type GenreExtraction = {
  excludedGenres: string[];
  soft: string[];
  issues: ConstraintIssue[];
};

type GenreMatch = {
  genre: string;
  index: number;
  text: string;
};

const MIN_YEAR = 1888;
const MAX_YEAR = 2100;

/**
 * Normalize whitespace without changing the user's meaning.
 */
function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/**
 * Validate supported release years.
 *
 * These bounds define the parser's supported domain.
 * They are not catalogue eligibility filters.
 */
function isValidYear(year: number): boolean {
  return Number.isSafeInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;
}

function releaseIssue(type: ConstraintIssue['type'], explanation: string): ConstraintIssue {
  return {
    type,
    field: 'releasePreference',
    explanation,
  };
}

/**
 * Parse explicit release preferences.
 *
 * Only recognized, unambiguous expressions become hard constraints.
 * Unknown expressions never produce guessed year boundaries.
 */
function parseReleasePreference(value: string): ParsedRelease {
  const text = normalizeText(value);

  if (/^(?:any release year|any year|no preference|doesn't matter)$/i.test(text)) {
    return {
      constraint: null,
      issue: null,
      soft: null,
    };
  }

  /*
   * Handle compound release boundaries before single expressions.
   *
   * Example:
   * After 2010 but before 2020
   *
   * Compatible compound expressions are preserved as ambiguous
   * because the current contract does not represent arbitrary
   * combinations of exclusive boundaries.
   */
  const compound = text.match(/^after\s+(\d{4})\s+but\s+before\s+(\d{4})$/i);

  if (compound) {
    const afterYear = Number(compound[1]);
    const beforeYear = Number(compound[2]);

    if (!isValidYear(afterYear) || !isValidYear(beforeYear)) {
      return {
        constraint: null,
        soft: null,
        issue: releaseIssue(
          'unsupported',
          'Compound release preference contains an unsupported year.',
        ),
      };
    }

    if (afterYear >= beforeYear - 1) {
      return {
        constraint: null,
        soft: null,
        issue: releaseIssue(
          'conflicting',
          'The requested release-year boundaries cannot both be satisfied.',
        ),
      };
    }

    return {
      constraint: null,
      soft: null,
      issue: releaseIssue(
        'ambiguous',
        'Compound release boundaries are not yet supported as an enforceable constraint.',
      ),
    };
  }

  const year = '(\\d{4})';

  const patterns: {
    regex: RegExp;
    build: (match: RegExpMatchArray) => ReleaseConstraint;
  }[] = [
    {
      regex: new RegExp(`^(?:released\\s+)?after\\s+${year}$`, 'i'),
      build: (match) => ({
        operator: 'after',
        year: Number(match[1]),
        inclusive: false,
      }),
    },
    {
      regex: new RegExp(`^(?:released\\s+)?before\\s+${year}$`, 'i'),
      build: (match) => ({
        operator: 'before',
        year: Number(match[1]),
        inclusive: false,
      }),
    },
    {
      regex: new RegExp(`^(?:released\\s+)?(?:in|from)\\s+${year}$`, 'i'),
      build: (match) => ({
        operator: 'exact',
        year: Number(match[1]),
        inclusive: true,
      }),
    },
    {
      regex: new RegExp(`^from\\s+${year}\\s+(?:onwards|onward)$`, 'i'),
      build: (match) => ({
        operator: 'after',
        year: Number(match[1]),
        inclusive: true,
      }),
    },
    {
      regex: new RegExp(`^between\\s+${year}\\s+and\\s+${year}$`, 'i'),
      build: (match) => ({
        operator: 'range',
        minYear: Number(match[1]),
        maxYear: Number(match[2]),
      }),
    },
  ];

  for (const { regex, build } of patterns) {
    const match = text.match(regex);

    if (!match) {
      continue;
    }

    const constraint = build(match);

    const years =
      constraint.operator === 'range'
        ? [constraint.minYear, constraint.maxYear]
        : [constraint.year];

    if (years.some((value) => !isValidYear(value))) {
      return {
        constraint: null,
        soft: null,
        issue: releaseIssue('unsupported', 'Release preference contains an unsupported year.'),
      };
    }

    if (constraint.operator === 'range' && constraint.minYear > constraint.maxYear) {
      return {
        constraint: null,
        soft: null,
        issue: releaseIssue('unsupported', 'Release preference contains a reversed year range.'),
      };
    }

    return {
      constraint,
      issue: null,
      soft: null,
    };
  }

  /*
   * Unknown expressions containing numerical years or decade
   * references must not silently become enforceable constraints.
   */
  if (/\b\d{4}\b|\b\d{4}s\b/i.test(text)) {
    return {
      constraint: null,
      soft: null,
      issue: releaseIssue(
        'ambiguous',
        'Release preference contains a year but cannot be interpreted unambiguously.',
      ),
    };
  }

  /*
   * Preserve vague preferences without enforcing them.
   */
  return {
    constraint: null,
    issue: null,
    soft: text,
  };
}

/**
 * Normalize catalogue genre names.
 *
 * The vocabulary is supplied by the caller.
 *
 * Invalid runtime values are rejected rather than silently
 * converted into strings.
 */
function normalizeCatalogueGenres(availableGenres: readonly string[]): string[] {
  if (!Array.isArray(availableGenres)) {
    throw new TypeError('Catalogue genres must be an array.');
  }

  const genres = new Map<string, string>();

  for (const value of availableGenres) {
    if (typeof value !== 'string') {
      throw new TypeError('Catalogue genres must contain only strings.');
    }

    const genre = normalizeText(value);

    if (!genre) {
      continue;
    }

    const key = genre.toLowerCase();

    if (!genres.has(key)) {
      genres.set(key, genre);
    }
  }

  return [...genres.values()].sort((a, b) => a.localeCompare(b));
}

/**
 * Escape catalogue values before inserting them into a regex.
 */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolve a regex match against the normalized catalogue.
 *
 * Unlike a non-null assertion, this checks the lookup result
 * at runtime.
 */
function resolveGenre(value: string, genreLookup: ReadonlyMap<string, string>): string | null {
  return genreLookup.get(value.toLowerCase()) ?? null;
}

/**
 * Extract regex matches while preserving their positions.
 *
 * Positions are needed to examine the surrounding clause.
 */
function collectGenreMatches(
  text: string,
  pattern: RegExp,
  genreLookup: ReadonlyMap<string, string>,
): GenreMatch[] {
  const matches: GenreMatch[] = [];

  for (const match of text.matchAll(pattern)) {
    const capturedGenre = match[1];

    if (!capturedGenre || match.index === undefined) {
      continue;
    }

    const genre = resolveGenre(capturedGenre, genreLookup);

    if (!genre) {
      continue;
    }

    matches.push({
      genre,
      index: match.index,
      text: match[0],
    });
  }

  return matches;
}

/**
 * Determine whether an exclusion occurs inside a potentially
 * misleading nested negation.
 *
 * This is intentionally conservative.
 *
 * We do not attempt unrestricted natural-language interpretation.
 */
function hasNestedNegation(text: string, match: GenreMatch): boolean {
  if (!/^without\b/i.test(match.text)) {
    return false;
  }

  const precedingText = text.slice(0, match.index);

  const clauses = precedingText.split(/[.!?;,]/);

  const currentClause = clauses[clauses.length - 1] ?? '';

  return /\b(?:don't want|do not want|not looking for)\b/i.test(currentClause);
}
/**
 * Detects conditional or compound genre exclusions.
 *
 * These expressions cannot safely be represented as a single
 * unconditional genre exclusion.
 *
 * Conservative behavior:
 * - Do not guess which genres should be excluded.
 * - Do not partially enforce compound instructions.
 * - Report ambiguity for later interpretation.
 */
function hasAmbiguousExclusionScope(
  text: string,
  match: GenreMatch,
  availableGenres: readonly string[],
): boolean {
  const clauseStart =
    Math.max(
      text.lastIndexOf('.', match.index),
      text.lastIndexOf('!', match.index),
      text.lastIndexOf('?', match.index),
      text.lastIndexOf(';', match.index),
    ) + 1;

  const remainingText = text.slice(clauseStart);

  // Conditional exclusions cannot be represented as hard filters.
  if (/\b(?:unless|except)\b/i.test(remainingText)) {
    return true;
  }

  // Detect coordinated genre expressions such as:
  // "No Action or Horror movies."
  const genreNames = availableGenres
    .map(escapeRegex)
    .sort((a, b) => b.length - a.length)
    .join('|');

  if (!genreNames) {
    return false;
  }

  const compoundPattern = new RegExp(
    `\\b(?:and|or)\\s+(?:${genreNames})(?:\\s+(?:movies|films))?\\b`,
    'i',
  );

  return compoundPattern.test(remainingText);
}

/**
 * Extract explicit genre exclusions.
 *
 * Historical enjoyment never cancels a current exclusion.
 *
 * Conflicting current instructions remain unresolved.
 *
 * Only genres supplied by the local catalogue are recognized.
 */
function extractGenreExclusions(
  answers: Answer,
  availableGenres: readonly string[],
): GenreExtraction {
  const genres = normalizeCatalogueGenres(availableGenres);

  if (genres.length === 0) {
    return {
      excludedGenres: [],
      soft: [],
      issues: [],
    };
  }

  const genreLookup = new Map(genres.map((genre) => [genre.toLowerCase(), genre]));

  const genrePattern = [...genres]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join('|');

  const exclusionPattern = new RegExp(
    `\\b(?:no|avoid|without|don't want|do not want)\\s+(${genrePattern})(?:\\s+(?:movies|films))?\\b`,
    'gi',
  );

  const positivePattern = new RegExp(
    `\\b(?:love|like|enjoy|want)\\s+(${genrePattern})(?:\\s+(?:movies|films))?\\b`,
    'gi',
  );

  const excludedGenres = new Map<string, string>();

  const currentPositiveGenres = new Set<string>();

  const soft: string[] = [];

  const issues: ConstraintIssue[] = [];

  const historicalText = normalizeText(answers.favoriteMovieAndWhy);

  const currentText = normalizeText(answers.moodPreference);

  /*
   * Step 1: Identify genuine current positive requests.
   *
   * A positive match inside "don't want" or "do not want"
   * must not be interpreted as a positive preference.
   */
  const positiveMatches = collectGenreMatches(currentText, positivePattern, genreLookup);

  for (const match of positiveMatches) {
    const precedingText = currentText.slice(0, match.index);

    const negatedWant =
      /^want\b/i.test(match.text) &&
      /(?:\bdon't\s+|\bdo\s+not\s+)$/.test(precedingText.toLowerCase());

    if (negatedWant) {
      continue;
    }

    currentPositiveGenres.add(match.genre.toLowerCase());
  }

  /*
   * Step 2: Identify current explicit exclusions.
   */
  const currentExclusions = collectGenreMatches(currentText, exclusionPattern, genreLookup);

  for (const match of currentExclusions) {
    if (
      hasNestedNegation(currentText, match) ||
      hasAmbiguousExclusionScope(currentText, match, genres)
    ) {
      issues.push({
        type: 'ambiguous',
        field: 'moodPreference',
        explanation: `Conditional, compound, or nested exclusion involving ${match.genre} was not enforced.`,
      });

      continue;
    }

    excludedGenres.set(match.genre.toLowerCase(), match.genre);
  }

  /*
   * Step 3: Preserve historical negative preferences.
   *
   * These are not automatically current hard requirements.
   */
  const historicalExclusions = collectGenreMatches(historicalText, exclusionPattern, genreLookup);

  for (const match of historicalExclusions) {
    const key = match.genre.toLowerCase();

    if (!excludedGenres.has(key)) {
      const preference = `Historical negative preference: ${match.genre}.`;

      if (!soft.includes(preference)) {
        soft.push(preference);
      }
    }
  }

  /*
   * Step 4: Detect genuine conflicts within current preferences.
   *
   * Historical enjoyment is deliberately excluded from this check.
   */
  for (const key of currentPositiveGenres) {
    const excludedGenre = excludedGenres.get(key);

    if (!excludedGenre) {
      continue;
    }

    excludedGenres.delete(key);

    issues.push({
      type: 'conflicting',
      field: 'moodPreference',
      explanation: `Current mood contains conflicting instructions about ${excludedGenre}.`,
    });
  }

  return {
    excludedGenres: [...excludedGenres.values()].sort(),
    soft,
    issues,
  };
}

/**
 * Extract supported explicit constraints from questionnaire answers.
 *
 * This function is pure:
 *
 * - Validates questionnaire input.
 * - Accepts catalogue genres from the caller.
 * - Does not query PostgreSQL.
 * - Does not call TMDB or an embedding provider.
 * - Does not mutate input data.
 * - Does not filter or rank movies.
 *
 * Ambiguous instructions never become guessed hard constraints.
 */
export function extractConstraints(
  answers: Answer,
  availableGenres: readonly string[],
): ExtractedConstraints {
  const validated = answerSchema.parse(answers);

  const release = parseReleasePreference(validated.releasePreference);

  const genres = extractGenreExclusions(validated, availableGenres);

  const issues: ConstraintIssue[] = [...genres.issues];

  if (release.issue) {
    issues.push(release.issue);
  }

  const explanations: string[] = [];

  if (release.constraint) {
    explanations.push(`Explicit release requirement: ${JSON.stringify(release.constraint)}.`);
  }

  for (const genre of genres.excludedGenres) {
    explanations.push(`Explicit genre exclusion: ${genre}.`);
  }

  return {
    hard: {
      release: release.constraint,
      excludedGenres: genres.excludedGenres,
    },
    soft: {
      release: release.soft,
      content: genres.soft,
    },
    issues,
    explanations,
  };
}
