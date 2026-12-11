export interface MovieDto {
  id: string;
  title: string;
  releaseYear: number;
  overview: string;
}

export interface RecommendationDto {
  id: string;
  movie: MovieDto;
  reason: string | null;
}

export interface SessionResponseDto {
  sessionId: string;
  status: string;
  recommendation: RecommendationDto | null;
  hasNext: boolean;
}
