import { sessionResponseSchema, type Answer, type SessionResponseDto } from '@popchoice/contracts';

const API_BASE = '/api/v1/recommendation-sessions';

interface ApiErrorResponse {
  error?: string;
}

export class SessionApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);

    this.name = 'SessionApiError';
    this.status = status;
  }
}

async function handleResponse(response: Response): Promise<SessionResponseDto> {
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);

    let message = `Request failed with status ${response.status}`;

    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as ApiErrorResponse).error === 'string'
    ) {
      message = (body as ApiErrorResponse).error!;
    }

    throw new SessionApiError(message, response.status);
  }

  const data: unknown = await response.json();

  return sessionResponseSchema.parse(data);
}

// POST: Create a new recommendation session
export async function createRecommendationSession(answers: Answer): Promise<SessionResponseDto> {
  const response = await fetch(API_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(answers),
  });

  return handleResponse(response);
}

// GET: Recover an existing recommendation session
export async function getRecommendationSession(sessionId: string): Promise<SessionResponseDto> {
  const response = await fetch(`${API_BASE}/${encodeURIComponent(sessionId)}`);

  return handleResponse(response);
}

// POST: Advance to the next movie recommendation
export async function advanceRecommendationSession(sessionId: string): Promise<SessionResponseDto> {
  const response = await fetch(`${API_BASE}/${encodeURIComponent(sessionId)}/next`, {
    method: 'POST',
  });

  return handleResponse(response);
}

// POST: Unlock the next batch of 10 recommendations
export async function unlockNextRecommendationBatch(
  sessionId: string,
): Promise<SessionResponseDto> {
  const response = await fetch(`${API_BASE}/${encodeURIComponent(sessionId)}/batches/next`, {
    method: 'POST',
  });

  return handleResponse(response);
}
