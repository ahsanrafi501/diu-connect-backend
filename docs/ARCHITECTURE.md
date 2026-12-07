# Backend architecture

The application is a modular Express service. Routes select handlers, controllers validate and translate HTTP inputs, services enforce domain rules, repositories encapsulate reused persistence queries, and Prisma owns the physical model. Multi-record transactional operations remain together in their service so their invariants and lock order are visible. Response DTO selections exclude credentials and restricted evidence.

```text
./
  prisma/               Schema, ordered SQL migrations, catalog/admin seed
  src/
    app.ts              App composition and injectable dependencies
    server.ts           Connections, listener and graceful shutdown
    config/             Environment, Prisma client, Nodemailer
    routes/             Versioned API routing
    controllers/        HTTP input/output and request schemas
    middleware/         Session authentication, CSRF, rate limits, errors
    services/           Business rules and atomic operations
    repositories/       Reused persistence queries and safe projections
    mcp/                OAuth provider, browser consent and tool adapter
    shared/             Domain errors, validation, dependency interfaces
  tests/                Unit and real service/protocol integration tests
```

Controllers do not grant access because a supplied account ID matches a request field. The authenticated principal chooses the owner. Academic affiliation is independent from email proof and access-role assignments. Students, alumni and faculty can overlap; moderators are explicitly assigned authority.

The earlier academic design assumed an external-owned identity source. The user's confirmed local-password flow intentionally extends the physical Account model with `passwordHash` and `emailVerifiedAt`. Opaque website sessions and verification challenges are in Redis. Registration temporarily stages a bcrypt hash with the email challenge, then persists it in PostgreSQL only after proof. The schema also adds optimistic profile versions, a canonical connection pair key and soft message removal for executable integrity rules. These changes must be reflected in the next report/diagram revision; the original diagrams are not silently claimed identical to this implementation.

The assessed relational domain retains 24 Prisma models. SQL migrations add constraints Prisma cannot fully describe, including the exact email domain, report-target exclusivity, valid numeric ranges and canonical distinct-member connection pairs. Application acceptance and project closure serialize using project-before-role locks. Verified institutional-identifier claims serialize on a shared advisory key. Database constraints complement request validation and services; they do not replace authorization.

Redis stores authentication state, verification throttles/attempts, request rate limits and MCP authorization state. No profile/search response cache is added because immediate visibility and revocation behavior are more important than an unmeasured caching benefit. Public bounded catalogs can be cached later with an explicit invalidation policy if profiling demonstrates a need.

The API is the JSON view in MVC. The small OAuth/approval HTML views serve account linking only. The Next.js frontend uses shadcn, Server Components for page reads and Client Components for forms, filters and TanStack Query. Reads forward only the intended member session with no-store. A same-origin proxy allowlists routes and methods, bounds request bodies and forwards permitted headers. Backend authorization remains mandatory for requests from both server-rendered pages and the browser.

Cloud media uploads, Google login, password recovery, a general social feed, groups and agentic RAG are not implemented implicitly because a supporting library appeared in an earlier package list. SMTP delivery is implemented through Nodemailer; use Mailpit locally and configure an authorized SMTP sender for a live environment.
