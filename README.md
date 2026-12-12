# PopChoice

PopChoice is a full-stack movie recommendation application built with React, TypeScript, Express, PostgreSQL, and Prisma in a pnpm monorepo. Users answer a short questionnaire and receive movie recommendations from a persisted session queue.

> **Project status:** Roadmap Tasks 1–21 have been implemented. The frontend screens exist, and the API supports session creation, recovery, and advancing through a deterministic recommendation queue. **Frontend-to-API integration (Task 22) is next.** Recommendations are currently deterministic rather than personalized; the end-to-end browser flow is not yet connected.

## Roadmap progress

- [ ] **Task 22: Connect frontend to API**: questionnaire submission → recommendation page → next recommendation.

Automated tests, external movie catalogue integration, personalized ranking, and deployment are **not part of the current completed implementation**.

## Technology stack

| Area               | Technology                              |
| ------------------ | --------------------------------------- |
| Frontend           | React, TypeScript, Vite, CSS Modules    |
| Backend            | Node.js, Express 5, TypeScript          |
| Shared contracts   | TypeScript, Zod                         |
| Database           | PostgreSQL 17                           |
| ORM                | Prisma 7 with PostgreSQL driver adapter |
| Local database     | Docker Compose with persistent volume   |
| Package management | pnpm workspace                          |
| Code quality       | ESLint, Prettier, strict TypeScript     |

## Architecture

The repository is organized by application and shared package:

- **`apps/web`**: questionnaire and recommendation screens, shared UI components, and design tokens. Currently uses mock data rather than live API requests.
- **`apps/api`**: Express HTTP API, feature-based routes/controllers/services, validation and error middleware, and Prisma access.
- **`packages/contracts`**: shared answer validation and API response types.

Backend request flow:

`HTTP request → route → validation middleware (where applicable) → controller → service → Prisma → PostgreSQL`

- **Routes** map URLs and HTTP methods to controllers.
- **Controllers** handle HTTP input and translate service outcomes into responses.
- **Services** implement session creation, recovery, and queue advancement.
- **Middleware** centralizes session ID validation and error handling.
- **Prisma** persists sessions, answers, and ordered movie references.

The session queue currently contains **up to 10 movies**, selected deterministically by movie ID. Questionnaire answers are saved, but **do not yet affect recommendation ranking**. Each session stores movie references and queue metadata, not duplicate movie descriptions.

## Project structure

```text
popchoice/
├── .env.example
├── docker-compose.yml
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── README.md
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── seed.ts
│   │   │   └── migrations/
│   │   ├── prisma7.config.ts
│   │   └── src/
│   │       ├── app.ts
│   │       ├── server.ts
│   │       ├── lib/prisma.ts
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
│       ├── public/
│       └── src/
│           ├── components/
│           │   ├── BrandHeader/
│           │   ├── ErrorState/
│           │   ├── LoadingState/
│           │   ├── PrimaryButton/
│           │   └── TextArea/
│           ├── pages/
│           │   ├── QuestionnairePage/
│           │   └── RecommendationPage/
│           ├── styles/token.css
│           ├── App.tsx
│           └── main.tsx
└── packages/
    └── contracts/
        └── src/
            ├── answer.ts
            ├── questionnaire.ts
            ├── session.ts
            └── index.ts
```

Generated Prisma Client files, dependencies, and build outputs are omitted.

## Database models

| Model                   | Purpose                                                                                      |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `Movie`                 | Stores movie metadata, including title, year, certificate, runtime, rating, and description. |
| `RecommendationSession` | Stores session ID, creation time, and `currentPosition` (initially `0`).                     |
| `SessionAnswer`         | Stores the three questionnaire answers linked to a session.                                  |
| `SessionRecommendation` | Links a session to a movie with queue `order` and `score`.                                   |

Queue positions and recommendation records persist across API restarts. A recovery request reads the current position without advancing it. The next endpoint advances the stored position when another recommendation is available.

## Local development

### Prerequisites

- Node.js (the project has been developed with Node.js 24)
- pnpm
- Docker Desktop with the Docker engine running

Run commands from the **repository root** unless another directory is specified.

### 1. Install dependencies

```powershell
pnpm install
```

### 2. Configure environment variables

Create `.env` in the repository root, using `.env.example` as the template. It must provide the PostgreSQL settings expected by `docker-compose.yml` and the API's `DATABASE_URL`.

```env
POSTGRES_DB=your_database_name
POSTGRES_USER=your_database_user
POSTGRES_PASSWORD=your_private_password
DATABASE_URL="postgresql://your_database_user:your_private_password@localhost:YOUR_HOST_PORT/your_database_name"
```

Replace `YOUR_HOST_PORT` with the **host port published in your actual `docker-compose.yml`**. The container's internal PostgreSQL port and the host port may differ. URL-encode reserved characters in the password when constructing `DATABASE_URL`.

**Never commit `.env` or real credentials.** Only commit placeholder values in `.env.example`.

### 3. Start PostgreSQL

```powershell
docker compose up -d
docker compose ps
```

The database uses a persistent Docker volume. **Do not run `docker compose down -v` unless you intend to delete local database data.**

### 4. Prepare Prisma

From the repository root:

```powershell
cd apps/api
pnpm prisma validate
pnpm prisma migrate deploy
pnpm prisma generate
```

`migrate deploy` applies existing migrations. It does not create new ones.

### 5. Seed and inspect development movies

From `apps/api`:

```powershell
pnpm prisma db seed
pnpm prisma studio
```

The seed script supplies development movies for the deterministic queue. Check the `Movie` table in Prisma Studio to confirm the records in your local database. Review the seed script before rerunning it on a database containing existing data.

### 6. Start the API

From `apps/api`, in its own terminal:

```powershell
pnpm dev
```

The API development script loads the repository-root `.env` using Node's `--env-file` option, then starts `tsx` in watch mode. The API has been tested locally on **port 4000**; use the port printed by your server if configured differently.

### 7. Start the frontend

From the repository root, in another terminal:

```powershell
cd apps/web
pnpm dev
```

Use the local URL printed by Vite (typically port `5173`). The frontend screens are not yet connected to the API.

## API endpoints

The following endpoints are implemented under `/api/v1`:

| Method | Path                                       | Purpose                                                                                 |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------------------- |
| `GET`  | `/health`                                  | Check API availability.                                                                 |
| `POST` | `/recommendation-sessions`                 | Validate answers, create a session, and persist its deterministic recommendation queue. |
| `GET`  | `/recommendation-sessions/:sessionId`      | Recover the current recommendation without changing the queue position.                 |
| `POST` | `/recommendation-sessions/:sessionId/next` | Advance to the next persisted recommendation.                                           |

### Create a session

With the API running, use PowerShell:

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

$session
```

The response includes `sessionId`, `status`, `recommendation`, and `hasNext`. Keep the returned ID for subsequent requests:

```powershell
$sessionId = $session.sessionId
```

### Recover a session

```powershell
Invoke-RestMethod `
    -Method Get `
    -Uri "http://localhost:4000/api/v1/recommendation-sessions/$sessionId"
```

### Advance to the next recommendation

```powershell
Invoke-RestMethod `
    -Method Post `
    -Uri "http://localhost:4000/api/v1/recommendation-sessions/$sessionId/next"
```

### API response behavior

- `201 Created`: session created.
- `200 OK`: session recovered or recommendation advanced.
- `400 Bad Request`: invalid questionnaire answers or invalid session ID.
- `404 Not Found`: session does not exist.
- `409 Conflict`: queue exhausted or detected position conflict.
- `500 Internal Server Error`: unexpected server error.

The API uses shared session response types from `@popchoice/contracts`.

## Code quality

From the repository root:

```powershell
pnpm format:check
```

From `apps/api`:

```powershell
pnpm exec tsc --noEmit
pnpm exec eslint src
```

These are local verification commands, not a claim that automated tests have been implemented. The API has been exercised manually with PowerShell and Prisma Studio.

## Next milestone

**Task 22: Connect the existing frontend screens to the API.** The intended user flow is:

`Questionnaire → Submit → Recommendation page → Go Again`

The backend session endpoints already exist. Frontend integration and subsequent roadmap phases remain outside the currently completed scope.
