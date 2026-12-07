# DIU Connect Backend

The API for Daffodil International University’s professional networking and
collaboration platform. It uses TypeScript, Express, Prisma, PostgreSQL, Redis
and Nodemailer. This repository contains the backend implementation used by the
frontend in the [combined DIU Connect project](https://github.com/ahsanrafi501/diu-connect/tree/codex/backend).

The API covers DIU email verification, Redis-backed sessions, member profiles,
academic affiliations, projects and applications, opportunities, connections,
messaging and moderation. MCP provides OAuth with PKCE, scoped search and
browser-approved profile changes.

See the [API reference](docs/API.md), [MCP guide](docs/MCP.md) and
[backend architecture](docs/ARCHITECTURE.md).

## Run locally

Use Node.js 24 and npm. From the repository root:

```sh
docker compose up -d
cp .env.example .env
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The API listens at `http://localhost:4000`. Check `/health` for liveness
and `/ready` for database and Redis readiness. With Compose, the Mailpit inbox
at `http://localhost:8025` receives registration emails for local testing.
You can also configure your own PostgreSQL, Redis and SMTP services in `.env`.

The earlier standalone series and the combined project have different Prisma
migration histories. Use a fresh PostgreSQL database for this version. If you
have data in the earlier standalone database, keep it and plan a data migration
before switching. This repository does not include a data conversion between
those histories.

Set `APP_ORIGIN` to the actual frontend origin and `MCP_PUBLIC_URL` to the
backend origin. Production requires HTTPS and an SMTP sender authorized by
your mail provider. Keep real credentials in environment variables.

To bootstrap a moderator, first register and verify their DIU account. Then set
`BOOTSTRAP_ADMIN_EMAIL` to its email while running `npm run db:seed`.
Remove that environment setting after seeding.

## Verify

```sh
npm run typecheck
npm run build
npm run format:check
npm test
npm run test:integration
```

The integration command starts disposable PostgreSQL and Redis processes,
applies migrations, and runs API, SMTP and MCP tests. A hosted ChatGPT account
connection also requires a reachable HTTPS MCP endpoint and separate verification.

## Source version

The initial standalone development series ends at
[`33694b6`](https://github.com/ahsanrafi501/diu-connect-backend/commit/33694b674e29fce96aaa3b03a66fa6daae8046b0).
The frontend-compatible backend was synchronized from
[`0afce5b`](https://github.com/ahsanrafi501/diu-connect/commit/0afce5b8a66c1eac50ee884f0738c0b19485cb3a).
