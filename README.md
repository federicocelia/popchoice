# PopChoice

PopChoice is a movie recommendation application under development in a pnpm full-stack monorepo. The project currently provides a React frontend scaffold, an Express API with a health endpoint, shared validation contracts, and a PostgreSQL database managed with Docker Compose and Prisma.

> **Status:** Foundation and contracts are established. Database migrations are defined and have been applied locally. A development movie seed script is implemented; successful execution and record counts should be verified before marking Task 11 complete. The questionnaire UI, recommendation engine, and end-to-end flow are not yet implemented.

## Roadmap progress

### Phase 1: Foundation

- [x] Task 1: pnpm monorepo with `apps/web`, `apps/api`, and `packages/contracts`
- [x] Task 2: Vite, React, and TypeScript frontend scaffold
- [x] Task 3: Express API and health endpoint
- [x] Task 4: ESLint, Prettier, and strict TypeScript configuration

### Phase 2: Contracts

- [x] Task 5: Shared questionnaire and session contracts
- [x] Task 6: Shared answer schema for `favoriteMovieAndWhy`, `releasePreference`, and `moodPreference`

### Phase 3: Database

- [x] Task 7: Docker Compose service for PostgreSQL 17
- [x] Task 8: Prisma 7 configuration
- [x] Task 9: Initial four-model Prisma schema
- [x] Task 10: Initial migration and movie-field migration (applied locally)
- [ ] Task 11: Seed development movies (script prepared; confirm successful run and database contents)

**Next checkpoint:** PostgreSQL is running and seeded. UI work belongs to Phase 4 after the database checkpoint.

## Technology stack

| Area                      | Technology                              |
| ------------------------- | --------------------------------------- |
| Frontend                  | React, TypeScript, Vite                 |
| Backend                   | Node.js, Express, TypeScript            |
| Shared contracts          | TypeScript, Zod                         |
| Database                  | PostgreSQL 17                           |
| Database environment      | Docker Compose with a persistent volume |
| ORM and migrations        | Prisma 7                                |
| PostgreSQL client adapter | `@prisma/adapter-pg`, `pg`              |
| Package management        | pnpm workspace                          |
| Code quality              | ESLint, Prettier, strict TypeScript     |

## Architecture

- `apps/web`: frontend application scaffold. It is not yet connected to the API.
- `apps/api`: Express server, health endpoint, Prisma schema, migrations, and seed script.
- `packages/contracts`: shared Zod schemas and inferred TypeScript types consumed by frontend and backend.
- Docker Compose runs the PostgreSQL server; Prisma connects to it from the API workspace.

The intended application flow is **React → Express API → Prisma → PostgreSQL**. The database and API scaffolding exist, but the movie recommendation flow is not yet wired together.

## Project structure

```text
popchoice/
├── .env.example
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── docker-compose.yml
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── README.md
├── apps/
│   ├── api/
│   │   ├── .gitignore
│   │   ├── eslint.config.js
│   │   ├── package.json
│   │   ├── prisma7.config.ts
│   │   ├── tsconfig.json
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── seed.ts
│   │   │   └── migrations/
│   │   │       ├── migration_lock.toml
│   │   │       ├── 20261211215636_init/migration.sql
│   │   │       └── 20261211220553_add_movie_fields/migration.sql
│   │   └── src/
│   │       ├── app.ts
│   │       ├── server.ts
│   │       └── modules/health/health.routes.ts
│   └── web/
│       ├── index.html
│       ├── package.json
│       ├── vite.config.ts
│       ├── public/favicon.svg
│       └── src/
│           ├── App.tsx
│           ├── App.css
│           ├── index.css
│           └── main.tsx
└── packages/
    └── contracts/
        ├── package.json
        ├── tsconfig.json
        └── src/
            ├── index.ts
            ├── answer.ts
            ├── questionnaire.ts
            └── session.ts
```

Generated dependencies, build output, and Prisma client files are omitted from this overview.

## Database models

The Prisma schema defines four models:

- **Movie:** `id`, `title`, `year`, `certificate`, `runtime`, `rating`, `description`, `createdAt`; relates to session recommendations.
- **RecommendationSession:** `id`, `createdAt`; relates to answers and recommendations.
- **SessionAnswer:** `id`, the three questionnaire answer fields, `sessionId`, and `createdAt`.
- **SessionRecommendation:** `id`, `sessionId`, `movieId`, and `createdAt`; relates a session to a movie.

The initial migration creates the four tables and foreign keys. A subsequent migration adds movie metadata columns. No recommendation scoring or queue logic has been implemented yet.

## Local development

### Prerequisites

- Node.js and pnpm
- Docker Desktop with the Docker engine running

Run commands from the **repository root** unless noted otherwise.

### 1. Install dependencies

```powershell
pnpm install
```

### 2. Configure private environment variables

Create a local `.env` at the repository root using `.env.example` as a template:

```env
POSTGRES_DB=your_database_name
POSTGRES_USER=your_database_user
POSTGRES_PASSWORD=your_private_password
DATABASE_URL="postgresql://your_database_user:your_private_password@localhost:5433/your_database_name"
```

The development Docker Compose configuration publishes PostgreSQL on **host port 5433**, forwarded to port **5432** inside the container. The `DATABASE_URL` must use port 5433 when connecting from Windows. If the password contains reserved URL characters, URL-encode it in `DATABASE_URL`.

**Never commit `.env` or real credentials.** `.env.example` is a placeholder-only template. Keep its port aligned with `docker-compose.yml`.

### 3. Start PostgreSQL

```powershell
docker compose up -d
docker compose ps
```

The database uses a named volume so its data persists across ordinary container restarts. **Do not use `docker compose down -v` unless you deliberately intend to delete the local database volume and its data.**

### 4. Check Prisma schema and migration status

```powershell
cd apps/api
pnpm prisma validate
pnpm prisma migrate status
```

To apply existing migrations to a newly created local database, use:

```powershell
pnpm prisma migrate deploy
```

To generate the Prisma Client after schema changes:

```powershell
pnpm prisma generate
```

The generated client is configured in `prisma/schema.prisma` and is not committed.

### 5. Seed development movies

From `apps/api`:

```powershell
pnpm prisma db seed
```

The seed script at `apps/api/prisma/seed.ts` contains **30 development movie entries** and uses the PostgreSQL driver adapter. The original roadmap target is 10–20 development movies; the current seed dataset exceeds that target. Verify the actual inserted count after running the command. The current `createMany` implementation does not automatically prevent duplicate inserts on repeated runs.

To inspect records in a browser:

```powershell
pnpm prisma studio
```

Open the local address printed by Prisma Studio. Studio is a database inspection/editing interface, not the application frontend.

### 6. Start the API

From the repository root (in a separate terminal):

```powershell
pnpm --filter api dev
```

The API has previously been run on port **4000**.

### 7. Start the frontend

From the repository root (in another terminal):

```powershell
pnpm --filter web dev
```

Vite typically serves the frontend on port **5173** unless that port is occupied or the Vite configuration specifies otherwise. Use the address printed in the terminal.

## Available API endpoint

```http
GET /api/v1/health
```

Expected response from the existing health route:

```json
{
  "status": "ok"
}
```

No questionnaire submission or recommendation endpoints are implemented yet.

## Shared contracts

`packages/contracts` provides the shared questionnaire/answer validation schema and session contract exports. The three answer fields are:

- `favoriteMovieAndWhy`
- `releasePreference`
- `moodPreference`

Both applications depend on `@popchoice/contracts` through the pnpm workspace.

## Code quality

The repository includes ESLint, Prettier, and TypeScript configuration. Root formatting commands include:

```powershell
pnpm format:check
pnpm format
```

## Roadmap boundary

The next milestone is **Task 11: verify that the development movie seed runs and the PostgreSQL `Movie` table contains the expected records**. Subsequent Phase 4 tasks cover Figma assets, design tokens, shared UI components, and mock-data questionnaire/recommendation screens. They have not been started in this README's documented state.
