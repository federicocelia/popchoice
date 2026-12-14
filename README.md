# PopChoice

**A full-stack movie recommendation application with persistent sessions and a tested React frontend.**

PopChoice guides users through a three-question movie questionnaire, creates a recommendation session through an Express API, and displays movies from a persisted queue. Users can request the next recommendation without creating another session. The current provider is deterministic: answers are stored but do not yet influence ranking.

> **Project status:** Roadmap **Tasks 1–23 implemented**, based on the supplied project history and test results. The browser-to-API flow (Task 22) is connected, and frontend automated tests (Task 23) are in place. **Next roadmap task: Task 24, API tests.** This is a local-development MVP, not a deployed or AI-personalized product.

## Current capabilities

- Three-question React questionnaire with shared Zod validation, field-length constraints, loading feedback, and retry behavior.
- Frontend API client for creating sessions, recovering session state, and advancing recommendations.
- Runtime validation of session responses using shared Zod schemas; handling of HTTP errors, network failures, and malformed responses.
- Express endpoints for health checks, session creation, recovery, and queue advancement.
- PostgreSQL persistence of questionnaire answers, sessions, queue positions, and ordered movie references.
- Deterministic queue of **up to 10 movies per session**; session queue records reference movies rather than duplicating movie metadata.
- Defensive handling of duplicate submissions, concurrent advancement, exhausted queues, and recovery conflicts.
- Backend input-sanitization utility (`apps/api/src/lib/sanitize.ts`) and validation/error middleware. Sanitization does not replace validation, safe rendering, or other security controls.
- Automated frontend tests and coverage reporting.

## Roadmap progress

The canonical roadmap is **PopChoice Execution Guide (v1)**. Its phases and task numbers are retained here; planned work is not represented as completed.

| Phase                         | Tasks | Status                                          |
| ----------------------------- | ----- | ----------------------------------------------- |
| 1. Foundation                 | 1–4   | Implemented                                     |
| 2. Shared contracts           | 5–6   | Implemented                                     |
| 3. Database                   | 7–11  | Implemented                                     |
| 4. UI                         | 12–16 | Implemented                                     |
| 5. Complete MVP flow          | 17–22 | Implemented, including frontend/API integration |
| 6. Testing before features    | 23–26 | **23 implemented; 24–26 pending**               |
| 7. TMDB integration           | 27–30 | Planned                                         |
| 8. Rule-based recommendations | 31–35 | Planned                                         |
| 9. AI retrieval               | 36–41 | Planned                                         |
| 10. Optional LLM layer        | 42–44 | Planned                                         |
| 11. Production readiness      | 45–50 | Planned                                         |
| 12. Deployment                | 51–55 | Planned                                         |
| 13. Stretch goals             | 56–60 | Planned                                         |

**Next:** Task 24 adds automated API tests, followed by queue tests (Task 25) and refresh/recovery tests (Task 26). TMDB, personalized ranking, embeddings, LLM explanations, production hardening, and deployment remain future phases.

## Technology stack

| Area                 | Technology                                         |
| -------------------- | -------------------------------------------------- |
| Frontend             | React, TypeScript, Vite, CSS Modules               |
| API                  | Node.js, Express 5, TypeScript                     |
| Shared contracts     | TypeScript, Zod                                    |
| Persistence          | PostgreSQL 17, Prisma 7, PostgreSQL driver adapter |
| Local infrastructure | Docker Compose, persistent database volume         |
| Monorepo             | pnpm workspaces                                    |
| Tests                | Vitest, React Testing Library, `user-event`, jsdom |
| Coverage             | Vitest V8 provider, text/HTML/JSON reports         |
| Quality              | ESLint, Prettier, strict TypeScript                |

## Architecture

```text
Browser (React questionnaire / recommendation page)
    -> session.api.ts (HTTP requests and response validation)
    -> Express routes
    -> validation / error middleware
    -> controllers
    -> session service / deterministic provider
    -> Prisma
    -> PostgreSQL

packages/contracts: shared request and response schemas/types
```

- **`apps/web`** owns the UI, local interaction state, and the session API client. It sends validated answers and consumes API responses; it does not access PostgreSQL directly.
- **`apps/api`** owns HTTP handling, business logic, sanitization/validation boundaries, and database access.
- **`packages/contracts`** defines the shared questionnaire/answer contracts and session response schemas. The frontend validates responses at runtime instead of relying only on TypeScript casts.

### Recommendation sessions

1. The user completes the questionnaire.
2. The frontend requests a new recommendation session.
3. The backend validates and stores the answers, creates a deterministic queue of up to 10 movie references, and returns the current recommendation.
4. **Go Again** requests the next item in the persisted queue.
5. Session recovery reads the current recommendation **without advancing the position**.
6. When the queue is exhausted, the UI stops offering advancement. Conflict handling can recover the latest session state.

The current provider selects predictably from seeded movies. **It does not yet personalize recommendations using questionnaire answers.**

## Repository structure

The following is a curated view of the **supplied current tree**. It omits repetitive component styles, migrations, generated outputs, and dependencies; it does not invent additional modules.

```text
popchoice/
├── .env.example
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── README.md
├── docker-compose.yml
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── seed.ts
│   │   │   └── migrations/
│   │   ├── prisma7.config.ts
│   │   └── src/
│   │       ├── app.ts
│   │       ├── server.ts
│   │       ├── lib/
│   │       │   ├── prisma.ts
│   │       │   └── sanitize.ts
│   │       ├── middleware/
│   │       │   ├── error.middleware.ts
│   │       │   └── validation.middleware.ts
│   │       └── modules/
│   │           ├── health/
│   │           │   ├── health.controller.ts
│   │           │   └── health.routes.ts
│   │           ├── recommendations/
│   │           │   └── deterministic.provider.ts
│   │           └── sessions/
│   │               ├── session.controller.ts
│   │               ├── session.routes.ts
│   │               └── session.service.ts
│   └── web/
│       ├── package.json
│       ├── vite.config.ts
│       ├── vitest.config.ts
│       ├── public/
│       └── src/
│           ├── App.tsx
│           ├── App.test.tsx
│           ├── App.validation.test.tsx
│           ├── App.guards.test.tsx
│           ├── main.tsx
│           ├── main.test.tsx
│           ├── components/
│           │   ├── BrandHeader/
│           │   ├── ErrorState/
│           │   ├── LoadingState/
│           │   ├── PrimaryButton/
│           │   └── TextArea/
│           ├── pages/
│           │   ├── QuestionnairePage/
│           │   └── RecommendationPage/
│           ├── services/
│           │   ├── session.api.ts
│           │   └── session.api.test.ts
│           ├── styles/token.css
│           └── test/setup.ts
└── packages/
    └── contracts/
        ├── package.json
        ├── vitest.config.ts
        └── src/
            ├── answer.ts
            ├── questionnaire.ts
            ├── session.ts
            ├── session.test.ts
            └── index.ts
```

Component and page tests are colocated with their implementations. The supplied tree also includes app-specific README files and `tree.txt` snapshots.

## Database

| Model                   | Responsibility                                            |
| ----------------------- | --------------------------------------------------------- |
| `Movie`                 | Movie catalogue metadata used by recommendations          |
| `RecommendationSession` | Session identity, timestamps, and current queue position  |
| `SessionAnswer`         | The three questionnaire answers associated with a session |
| `SessionRecommendation` | Ordered session-to-movie references and queue scores      |

The queue position persists across API restarts. A GET recovery request does not advance it; advancement uses POST. The seed data supports local deterministic recommendations.

## Local development

### Prerequisites

- Node.js (developed with Node.js 24)
- pnpm
- Docker Desktop or another working Docker Compose environment

Unless otherwise indicated, run commands from the **repository root**.

### 1. Install dependencies

```powershell
pnpm install
```

### 2. Configure environment

Create a root `.env` from `.env.example`. Supply the PostgreSQL values required by `docker-compose.yml` and the API's `DATABASE_URL`.

```dotenv
POSTGRES_DB=your_database_name
POSTGRES_USER=your_database_user
POSTGRES_PASSWORD=your_private_password
DATABASE_URL="postgresql://your_database_user:your_private_password@localhost:YOUR_HOST_PORT/your_database_name"
```

Use the actual host port published by `docker-compose.yml`; URL-encode reserved characters in the connection-string password. **Never commit real credentials or `.env`.**

### 3. Start PostgreSQL

```powershell
docker compose up -d
docker compose ps
```

The database uses a persistent volume. `docker compose down -v` **deletes volume data** and should not be used casually.

### 4. Prepare Prisma

```powershell
cd apps/api
pnpm prisma validate
pnpm prisma migrate deploy
pnpm prisma generate
```

`migrate deploy` applies existing migrations; it does not create new migrations.

### 5. Seed and inspect local data

From `apps/api`:

```powershell
pnpm prisma db seed
pnpm prisma studio
```

Review `prisma/seed.ts` before reseeding a database that contains existing records.

### 6. Run the API

From `apps/api`, in a dedicated terminal:

```powershell
pnpm dev
```

The API has been exercised locally on port **4000**. Use the actual configured port if different.

### 7. Run the frontend

From the repository root, in another terminal:

```powershell
pnpm --dir apps/web dev
```

Open the local URL printed by Vite (commonly port **5173**). The frontend now calls the session API through its `session.api.ts` client; both services must be available for the full local flow.

## HTTP API

The API routes are prefixed with `/api/v1`.

| Method | Endpoint                                          | Purpose                                         |
| ------ | ------------------------------------------------- | ----------------------------------------------- |
| `GET`  | `/api/v1/health`                                  | Health check                                    |
| `POST` | `/api/v1/recommendation-sessions`                 | Validate answers, create session, persist queue |
| `GET`  | `/api/v1/recommendation-sessions/:sessionId`      | Recover current session without advancing       |
| `POST` | `/api/v1/recommendation-sessions/:sessionId/next` | Advance the persisted queue                     |

### Create a session (PowerShell)

```powershell
$body = @{
    favoriteMovieAndWhy = "Inception because I enjoy science fiction"
    releasePreference = "Any"
    moodPreference = "Happy"
} | ConvertTo-Json

$session = Invoke-RestMethod `
    -Method Post `
    -Uri "http://localhost:4000/api/v1/recommendation-sessions" `
    -ContentType "application/json" `
    -Body $body

$sessionId = $session.sessionId
$session
```

### Recover the session

```powershell
Invoke-RestMethod `
    -Method Get `
    -Uri "http://localhost:4000/api/v1/recommendation-sessions/$sessionId"
```

### Advance the recommendation

```powershell
Invoke-RestMethod `
    -Method Post `
    -Uri "http://localhost:4000/api/v1/recommendation-sessions/$sessionId/next"
```

The shared response contract includes `sessionId`, `status`, `recommendation`, and `hasNext`. The frontend validates this response with Zod. The API distinguishes validation errors, missing sessions, conflicts/exhausted queues, and unexpected failures. Observed response statuses include `201`, `200`, `400`, `404`, `409`, and `500`.

## Testing and coverage

### Frontend

Vitest runs React Testing Library tests covering questionnaire validation, submission, loading and disabled states, accessibility, API error handling, session creation, recommendation advancement, queue exhaustion, conflict recovery, defensive guards, and application bootstrap.

```powershell
pnpm --dir apps/web test:run
pnpm --dir apps/web test:coverage
```

The coverage command produces terminal, HTML, and JSON reports. To open the HTML report on Windows:

```powershell
Start-Process .\apps\web\coverage\index.html
```

**Latest reported frontend run:** 101 tests passed across 11 test files.

| Metric     | Reported coverage | Per-file threshold |
| ---------- | ----------------: | -----------------: |
| Statements |              100% |               100% |
| Branches   |            98.41% |                95% |
| Functions  |              100% |               100% |
| Lines      |              100% |               100% |

Thresholds are enforced per file. The remaining uncovered branch is a defensive null-state path in `App.tsx`; it has been retained rather than weakening application logic to reach an arbitrary percentage. Coverage measures execution, not proof of correctness.

### Shared contracts

```powershell
pnpm --dir packages/contracts test:run --coverage
```

The contracts package has Vitest/V8 configured with **100% per-file thresholds**. Its session schema tests passed in the last reported run, but the **package-wide coverage gate did not pass**: `answer.ts` and `questionnaire.ts` were not covered, and `index.ts` appeared as unexecuted in the report. Do not interpret the session schema's 100% result as complete package coverage.

### API and queue tests

Automated API tests (Task 24), queue tests (Task 25), and refresh/recovery tests (Task 26) are **not yet confirmed as implemented**. The backend endpoints have been exercised manually with PowerShell and Prisma Studio.

### Quality checks

From the repository root:

```powershell
pnpm format:check
pnpm --dir apps/web lint
pnpm --dir apps/web build
```

From `apps/api`:

```powershell
pnpm exec tsc --noEmit
pnpm exec eslint src
```

The API commands above assume the current working directory is `apps/api`. Run checks locally before committing; the README does not claim that every check has passed in the current checkout.

## Security and reliability boundaries

- Validate questionnaire input using shared Zod schemas; the API must not rely solely on frontend checks.
- The backend includes an input-sanitization utility. Its presence alone does not establish protection against every injection or output-encoding risk.
- Validate session API responses at runtime in the frontend.
- Keep database credentials server-side and out of version control.
- Prevent duplicate UI requests and handle exhausted queues and HTTP conflicts.
- Preserve existing session state when a recommendation advancement fails.

**Not yet documented as production-ready:** rate limiting, session retention, structured observability, backups, deployment, and end-to-end browser automation. These remain in later roadmap phases.

## Next milestone

**Task 24: Add API tests**, followed by **Task 25: Queue tests** and **Task 26: Refresh/recovery tests**. Also complete the uncovered shared-contract modules so the contracts coverage gate can pass. Do not advance into TMDB or AI work until the testing phase is complete.
