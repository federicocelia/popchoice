# PopChoice

PopChoice is a movie recommendation application that recommends films based on a user's mood, preferences, and viewing context.

This project is being developed following a phased implementation roadmap, starting with a single-user MVP and later expanding to group recommendations.

---

# Current Status

## Phase 1 - Foundation

Completed:

- [x] Task 1 - Monorepo setup
- [x] Task 2 - React application (Vite + React + TypeScript)
- [x] Task 3 - Express API and health endpoint
- [x] Task 4 - ESLint, Prettier, and strict TypeScript

Next:

- [ ] Phase 2 - Contracts
- [ ] Shared DTOs
- [ ] Shared validation schemas

---

# Architecture

## Frontend

- React
- TypeScript
- Vite

Location:

```text
apps/web
```

## Backend

- Node.js
- Express
- TypeScript

Location:

```text
apps/api
```

## Future Technologies

Planned for later phases:

- PostgreSQL
- Prisma
- TMDB
- pgvector
- React Hook Form
- Zod
- TanStack Query

---

# Repository Structure

```text
popchoice/
│
├── apps/
│   ├── web/
│   └── api/
│
├── packages/
│   └── contracts/
│
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

---

# Running the Frontend

From the project root:

```bash
pnpm --filter web dev
```

Default URL:

```text
http://localhost:5173
```

---

# Running the API

From the project root:

```bash
pnpm --filter api dev
```

Default URL:

```text
http://localhost:4000
```

---

# Health Check

Endpoint:

```http
GET /api/v1/health
```

Example Response:

```json
{
  "status": "ok"
}
```

---

# Code Quality

This repository uses:

- ESLint
- Prettier
- TypeScript Strict Mode

Format the project:

```bash
pnpm format
```

---

# Roadmap

Current implementation follows the PopChoice Execution Guide.

Current milestone:

```text
Phase 2 - Contracts
```

The next goal is to define:

- Shared API contracts
- Request DTOs
- Response DTOs
- Questionnaire schemas
