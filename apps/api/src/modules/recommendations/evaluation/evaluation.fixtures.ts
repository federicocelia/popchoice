import type { Answer } from '@popchoice/contracts';

export type EvaluationCase = {
  id: string;
  scenario: string;
  answers: Answer;
  expectedThemes: string[];
  exclusions: string[];
  relevantMovieIds: string[];
  irrelevantMovieIds: string[];
};

type EvaluationScenario = {
  id: string;
  expectedThemes: string[];
  exclusions: string[];
  variations: Answer[];
};

const scenarios: EvaluationScenario[] = [
  {
    id: 'emotional-exploration',
    expectedThemes: ['Exploration', 'Discovery', 'Human connection', 'Emotional storytelling'],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love Interstellar because it combines space exploration with emotional storytelling, family relationships, sacrifice, and the mysteries of the universe.',
        releasePreference: 'Any release year',
        moodPreference: 'Something emotional, inspiring, and thought-provoking.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Arrival. I enjoy stories about discovering the unknown, communicating across differences, and making difficult personal choices.',
        releasePreference: 'Any release year',
        moodPreference: 'Reflective, mysterious, and emotionally powerful.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy movies where ordinary people confront enormous mysteries, travel beyond familiar worlds, and discover what truly matters in their lives.',
        releasePreference: 'Any release year',
        moodPreference: 'Wonder, curiosity, and emotional discovery.',
      },
    ],
  },
  {
    id: 'psychological-mystery',
    expectedThemes: ['Psychological tension', 'Uncertainty', 'Hidden truths', 'Mystery'],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love Shutter Island because of its psychological complexity, unreliable characters, hidden clues, and surprising revelations.',
        releasePreference: 'Any release year',
        moodPreference: 'Dark, mysterious, and intellectually challenging.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Memento. I enjoy stories where memories cannot be trusted and the audience must reconstruct what happened.',
        releasePreference: 'Any release year',
        moodPreference: 'Suspenseful and thought-provoking.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy movies where appearances are deceptive, characters question reality, and small details gradually reveal a larger mystery.',
        releasePreference: 'Any release year',
        moodPreference: 'Unsettling, cerebral, and suspenseful.',
      },
    ],
  },
  {
    id: 'uplifting',
    expectedThemes: ['Kindness', 'Optimism', 'Friendship', 'Emotional comfort'],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love Paddington because of its kindness, gentle humor, charming characters, and optimistic view of people.',
        releasePreference: 'Any release year',
        moodPreference: 'Cheerful, comforting, and relaxing.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Amélie. I enjoy imaginative stories about small acts of kindness, everyday beauty, and meaningful human connections.',
        releasePreference: 'Any release year',
        moodPreference: 'Warm, whimsical, and uplifting.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy films about friendship, generosity, and finding happiness in ordinary moments.',
        releasePreference: 'Any release year',
        moodPreference: 'Peaceful, positive, and emotionally reassuring.',
      },
    ],
  },
  {
    id: 'psychological-horror',
    expectedThemes: ['Fear', 'Isolation', 'Psychological tension', 'Unsettling atmosphere'],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love The Shining because of its isolated setting, psychological tension, unsettling atmosphere, and gradual descent into madness.',
        releasePreference: 'Any release year',
        moodPreference: 'Dark, frightening, and deeply unsettling.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Hereditary. I enjoy stories about family trauma, disturbing mysteries, and unavoidable danger.',
        releasePreference: 'Any release year',
        moodPreference: 'Intense, disturbing, and psychologically terrifying.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy films where something feels terribly wrong, danger remains partly unseen, and tension builds through uncertainty and isolation.',
        releasePreference: 'Any release year',
        moodPreference: 'Ominous, suspenseful, and frightening.',
      },
    ],
  },
  {
    id: 'romance',
    expectedThemes: [
      'Romantic relationships',
      'Emotional intimacy',
      'Personal connection',
      'Character development',
    ],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love Before Sunrise because of its natural conversations, emotional honesty, romantic connection, and exploration of relationships.',
        releasePreference: 'Any release year',
        moodPreference: 'Romantic, intimate, and thoughtful.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Eternal Sunshine of the Spotless Mind. I enjoy emotional stories about love, memory, heartbreak, and complicated relationships.',
        releasePreference: 'Any release year',
        moodPreference: 'Bittersweet, emotional, and reflective.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy character-driven stories about people forming meaningful connections, confronting vulnerabilities, and discovering how relationships change their lives.',
        releasePreference: 'Any release year',
        moodPreference: 'Tender, heartfelt, and emotionally engaging.',
      },
    ],
  },
  {
    id: 'adventure-survival',
    expectedThemes: ['Survival', 'Exploration', 'Resilience', 'Problem-solving'],
    exclusions: [],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love The Martian because of its survival challenges, scientific problem-solving, exploration, and determination against impossible odds.',
        releasePreference: 'Any release year',
        moodPreference: 'Adventurous, exciting, and inspiring.',
      },
      {
        favoriteMovieAndWhy:
          'My favorite movie is Life of Pi. I enjoy stories about surviving extraordinary circumstances, discovering personal strength, and confronting the unknown.',
        releasePreference: 'Any release year',
        moodPreference: 'Immersive, adventurous, and emotionally rewarding.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy stories where characters face dangerous environments and rely on ingenuity and courage to survive.',
        releasePreference: 'Any release year',
        moodPreference: 'Exciting, suspenseful, and ultimately hopeful.',
      },
    ],
  },
  {
    id: 'conflicting-preferences',
    expectedThemes: ['Preference conflicts', 'Mood alignment', 'Negation'],
    exclusions: ['Unwanted frightening content', 'Excessive action', 'Tragic romantic outcomes'],
    variations: [
      {
        favoriteMovieAndWhy:
          'I love horror movies because of their mysteries and imaginative storytelling, but I do not want anything frightening tonight.',
        releasePreference: 'Any release year',
        moodPreference:
          'Something mysterious but relaxing, without disturbing or terrifying scenes.',
      },
      {
        favoriteMovieAndWhy:
          'I love science fiction because of its philosophical questions and futuristic ideas, but I dislike constant fighting and explosions.',
        releasePreference: 'Any release year',
        moodPreference: 'Quiet, intelligent, contemplative, and emotionally meaningful.',
      },
      {
        favoriteMovieAndWhy:
          'I enjoy romantic movies because of their emotional connections, but I do not want tragic endings or heartbreaking stories.',
        releasePreference: 'Any release year',
        moodPreference: 'Romantic, cheerful, optimistic, and comforting.',
      },
    ],
  },
];

export const evaluationCases: EvaluationCase[] = scenarios.flatMap((scenario) =>
  scenario.variations.map((answers, index) => ({
    id: `${scenario.id}-${index + 1}`,
    scenario: scenario.id,
    answers,
    expectedThemes: [...scenario.expectedThemes],
    exclusions: [...scenario.exclusions],
    relevantMovieIds: [],
    irrelevantMovieIds: [],
  })),
);
