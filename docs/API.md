# Backend API

Base path: `/api/v1`. Successful responses use `{ "data": ... }`; errors use `{ "error": { "code": "...", "message": "..." } }`. The API never returns password hashes, Redis session tokens, verification code hashes or OAuth secrets.

## Account access

All addresses must have the exact domain `diu.edu.bd`. Addresses are trimmed and lowercased. Subdomains, lookalike domains, display-name addresses and suffixes such as `diu.edu.bd.evil` are rejected.

Public authentication POST requests require `Origin: APP_ORIGIN`. For authenticated mutations, send the `diu_session` cookie, the same Origin, and `X-CSRF-Token` obtained from login or `GET /auth/me`. GET reads do not require a browser Origin. Cookies are HttpOnly, SameSite=Lax and Secure in production. Redis unavailability denies access rather than trusting a stale local session.

| Method | Path | Body / purpose |
|---|---|---|
| POST | `/auth/register` | `{ "email": "member@diu.edu.bd", "password": "a long unique password" }`; returns `registrationId` |
| POST | `/auth/resend-verification` | `{ "email": "...", "registrationId": "..." }` |
| POST | `/auth/verify-email` | `{ "email": "...", "registrationId": "...", "code": "123456" }` |
| POST | `/auth/login` | email and password; sets cookie and returns CSRF token |
| GET | `/auth/me` | current account and CSRF token |
| POST | `/auth/logout` | revoke current Redis session |
| POST | `/auth/logout-all` | invalidate prior website sessions for this account |

Keep `registrationId` with the registration form until verification completes. It is a random challenge identifier returned only to the initiating client; it is not emailed. The emailed code alone cannot verify somebody else's registration attempt. An account is persisted after successful email proof. The password hash is staged with its challenge in Redis for up to ten minutes, then stored in PostgreSQL; plaintext passwords are never persisted. Repeated registration is throttled. Codes have a ten-minute TTL, a five-attempt limit and atomic single-use consumption. Email delivery failures are reported without claiming mail was sent.

## Member resources

Network participation requires an active, email-verified account, a profile and an approved, unrevoked affiliation. Email proof does not grant academic affiliation verification or moderator authority. Profile onboarding remains available before academic review.

| Method | Path | Purpose |
|---|---|---|
| GET | `/catalog` | bounded departments, skills and interests |
| GET | `/profiles/me` | own profile, or null before creation |
| PATCH / PUT | `/profiles/me` | allowed own-profile fields; optional `expectedVersion` |
| GET | `/profiles` | permitted member discovery |
| GET | `/profiles/:accountId` | visible member profile |
| GET / POST | `/affiliations` | own affiliations / submit affiliation for review |
| GET / POST | `/projects` | discover / create a project with roles |
| GET | `/projects/mine` | own projects |
| GET | `/projects/:id` | permitted project details |
| PATCH | `/projects/:id` | edit owned open-project scalar metadata |
| POST | `/projects/:id/close` | close an owned open project |
| POST | `/project-roles/:id/applications` | `{ "introduction": "At least twenty characters..." }` |
| GET | `/applications` | own applications and applications to owned projects |
| POST | `/applications/:id/withdraw` | withdraw a pending own application |
| POST | `/applications/:id/decision` | `{ "decision": "ACCEPTED" }` or `DECLINED` |
| GET / POST | `/opportunities` | discover / publish an opportunity |
| GET | `/opportunities/saved` | current permitted saved opportunities |
| GET | `/opportunities/:id` | permitted opportunity details |
| PATCH | `/opportunities/:id` | edit owned open-opportunity scalar metadata |
| POST | `/opportunities/:id/close` | close an owned opportunity |
| PUT / DELETE | `/opportunities/:id/save` | save / unsave |
| GET / POST | `/connections` | list / request with `{ "recipientId": "uuid" }` |
| POST | `/connections/:id/response` | `{ "decision": "ACCEPTED" }` or `REJECTED` |
| DELETE | `/connections/:id` | remove a pending or accepted connection |
| GET / POST | `/conversations/:id/messages` | read / send `{ "body": "Hello" }` |
| POST | `/reports` | one target ID and a reason |
| GET | `/mcp-links` | own OAuth link metadata |
| DELETE | `/mcp-links/:id` | revoke one owned OAuth link and its effective access |

Search/list routes accepting pagination use `page` (1–10,000), `limit` (1–50) and optional `q` (at most 100 characters). Some personal history collections have a fixed upper bound of 100 records. No permission-dependent profile or search cache is enabled: changes to visibility, verification and connection access are checked against current records.

Profile fields: `displayName`, `headline`, `bio`, `availabilityHours`, `portfolioUrl`, `visibility` (`MEMBERS`, `CONNECTIONS`, `PRIVATE`), `skillIds`, `interestIds`, `expectedVersion`. Unknown fields are rejected. Identity, authority, verified badges and the owner cannot be changed through this endpoint. Read the current version before sending an optimistic update.

Affiliation submission: `departmentId`, `kind` (`STUDENT`, `ALUMNUS`, `FACULTY`), optional `institutionalIdentifier`, `startYear`, optional `endYear` and `evidenceRef`. Evidence references are restricted review metadata, not public search fields. Uploading/hosting evidence is not implemented by an arbitrary external URL fetch.

Project creation example:

```json
{
  "title": "Campus startup collaboration",
  "description": "Build and validate a student service with a cross-department team.",
  "stage": "IDEA",
  "compensationKind": "UNPAID",
  "roles": [{ "title": "Backend developer", "capacity": 1, "expectedHours": 5, "skillIds": [] }]
}
```

Opportunity creation requires an approved alumni or faculty affiliation. Fields are `title`, `description`, `type`, `eligibility`, optional `deadline`, optional `applicationUrl`, `locationMode`, and optional `skillIds`. Dates use ISO date-time strings. See the request schemas for exact length limits.

Reports accept exactly one of `targetAccountId`, `targetProjectId`, `targetOpportunityId`, `targetMessageId`, plus `reason`. The target must be accessible to the reporter. PostgreSQL also enforces the exclusive-target invariant.

## Moderator resources

| Method | Path | Purpose |
|---|---|---|
| GET | `/moderation/verifications` | pending verification queue |
| POST | `/moderation/verifications/:id/decision` | `decision`: APPROVED/REJECTED/REVOKED; `reason` |
| GET | `/moderation/reports` | open reports with permitted target context |
| POST | `/moderation/reports/:id/decision` | `type`: NO_ACTION/REMOVE_CONTENT/SUSPEND_ACCOUNT; `notes` |

A moderator cannot approve their own affiliation or decide their own report. Report decisions append a moderation action and change the target/report in one transaction. Message removal preserves the report relationship through soft removal. Project role acceptance uses consistent project/role locks and a capacity check inside the transaction.

## Health

`GET /health` reports process liveness. `GET /ready` checks PostgreSQL and Redis. Neither endpoint exposes connection strings or service credentials.
