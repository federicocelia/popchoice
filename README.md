# PopChoice

PopChoice is a movie recommendation application being developed as a full-stack monorepo.

The project is currently in the foundation and contracts phase of development.

---

# Current Status

## Completed

### Phase 1 - Foundation

- [x] Task 1 - Repository setup
- [x] Task 2 - React application (Vite + React + TypeScript)
- [x] Task 3 - Express API setup
- [x] Task 4 - ESLint, Prettier, and strict TypeScript configuration

### Phase 2 - Contracts

- [x] Task 5 - Shared contracts package
  - Questionnaire schema
  - Session response DTOs
  - Shared exports

---

# Current Architecture

## Frontend

Location:

```text
apps/web
```

Technology:

- React
- TypeScript
- Vite

## Backend

Location:

```text
apps/api
```

Technology:

- Node.js
- Express
- TypeScript

## Shared Contracts

Location:

```text
packages/contracts
```

Contains:

- Questionnaire schema
- Session response DTOs
- Shared exports

---

# Project Structure

```text
popchoice/
│
├── apps/
│   ├── api/
│   │   ├── eslint.config.js
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── app.ts
│   │       ├── server.ts
│   │       └── modules/
│   │           └── health/
│   │               └── health.routes.ts
│   │
│   └── web/
│       ├── public/
│       │   └── favicon.svg
│       ├── src/
│       │   ├── App.css
│       │   ├── App.tsx
│       │   ├── index.css
│       │   └── main.tsx
│       ├── eslint.config.js
│       ├── index.html
│       ├── package.json
│       ├── tsconfig.app.json
│       ├── tsconfig.json
│       ├── tsconfig.node.json
│       └── vite.config.ts
│
├── packages/
│   └── contracts/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── questionnaire.ts
│           └── session.ts
│
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
└── README.md
```

---

# Available Endpoints

## Health Check

```http
GET /api/v1/health
```

Response:

```json
{
  "status": "ok"
}
```

---

# Code Quality

Configured:

- ESLint
- Prettier
- TypeScript Strict Mode

---

# Running the Frontend

```bash
pnpm --filter web dev
```

Default URL:

```text
http://localhost:5173
```

---

# Running the API

```bash
pnpm --filter api dev
```

Default URL:

```text
http://localhost:4000
```

---

# Current Roadmap Position

Current completed task:

```text
Phase 2 - Task 5
Create shared contracts package
```

Next task:

```text
Phase 2 - Task 6
Create answer model
```
