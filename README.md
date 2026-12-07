# DIU Connect Backend

DIU Connect is a software engineering final-year project for the Daffodil International University community. It connects students, alumni, and faculty around collaboration projects and career opportunities.

This repository contains the TypeScript and Express backend and its Prisma schema for PostgreSQL. Redis stores email verification challenges, sessions and temporary MCP data. The frontend has its own repository.

## Run the API

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open `http://localhost:4000/health` to check that the HTTP process responds.
Set the `PORT` environment variable to use another port.

For example, run `PORT=4001 npm run dev` and open
`http://localhost:4001/health`. The server rejects invalid ports before listening.

## Set up the account database

Create an empty PostgreSQL database and start Redis 6.2 or later. Copy `.env.example` to
`.env` and set `DATABASE_URL` and `REDIS_URL` for those services. Use a
`rediss://` URL if your Redis server requires TLS. Then run:

```sh
npm run db:migrate
npm run dev
```

The first migration creates the `Account` table and enforces one account per
normalized `@diu.edu.bd` email. It stores a password hash and the time email
verification completed. The registration endpoint checks this table before
issuing a challenge. Account creation happens after email verification.

Open `http://localhost:4000/ready` to check whether the API can read the
migrated `Account` table and get a response from Redis. It returns HTTP 503
if either service is unavailable or the migration has not been applied.
Readiness also checks the migrated `Profile` table. The `/health` route checks
only whether the HTTP server responds.

## Configure verification email

Set `SMTP_HOST`, `SMTP_PORT`, and `MAIL_FROM` to configure Nodemailer.
For local development, an unauthenticated SMTP capture server can listen on
`127.0.0.1:1025`. For an authenticated SMTP relay, set both `SMTP_USER` and
`SMTP_PASSWORD`. The transport uses TLS immediately on port 465 and requires
STARTTLS for other remote, authenticated, or production connections.

Set `EMAIL_VERIFICATION_SECRET` to a unique value generated with
`openssl rand -hex 32`. With PostgreSQL, Redis and SMTP configured, send a JSON
body containing `email` and `password` to `POST /api/v1/auth/register`.
The API returns HTTP 202 with `data.registrationId`. Send the same email,
the registration ID and the six-digit code as JSON fields `email`,
`registrationId` and `code` to `POST /api/v1/auth/verify-email`. A successful
verification creates or verifies the PostgreSQL account and returns HTTP 200.
Codes expire after ten minutes or five unsuccessful attempts.

Send `email` and `password` to `POST /api/v1/auth/login` after verification.
A successful sign-in returns the account and sets the HttpOnly `diu_session`
cookie. The session expires in Redis and in the browser after
`SESSION_TTL_SECONDS` (seven days by default). Production cookies require HTTPS.

Use `GET /api/v1/auth/me` with the session cookie to read the signed-in account
and its CSRF token. Send the same cookie and the token in the `X-CSRF-Token`
header to `POST /api/v1/auth/logout`. Logout removes that session from Redis
and clears the browser cookie.

## Manage a profile

Use `GET /api/v1/profiles/me` with the session cookie to read the member's
profile. It returns `data: null` until the member creates one. Send the cookie
and `X-CSRF-Token` on `PATCH /api/v1/profiles/me`. Set `expectedVersion` to
`0` and supply a `displayName` for creation. For updates, send the version
returned by the last read and the fields to change. HTTP 409 means the
profile changed and the client must reload it before saving.

Use `GET /api/v1/catalog` with the session cookie to list available skills
and interests. The migration adds a starter catalog. A profile save can
replace either selection with `skillIds` or `interestIds`. Omit a field
to keep its current selection, or send an empty array to clear it.

Verified members can search display names, headlines, skills and interests with
`GET /api/v1/profiles?q=&page=1&limit=20` and open matching profiles with
`GET /api/v1/profiles/:accountId`. The API includes the viewer's own profile.
Profiles set to `MEMBERS` are visible to verified members. Profiles set to
`CONNECTIONS` are visible to the owner and accepted connections. Private
profiles are visible to their owners.

## Manage connections

List your connections with `GET /api/v1/connections`. Send a request with
`POST /api/v1/connections` and a JSON `recipientId`. The recipient can post
`ACCEPTED` or `REJECTED` as the `decision` to
`/api/v1/connections/:id/response`. Either participant can cancel or remove
a connection with `DELETE /api/v1/connections/:id`. The write routes require
the session cookie and `X-CSRF-Token`.

Accepting a connection opens a conversation. Its ID is returned on acceptance
and in the accepted connection list. Read messages with
`GET /api/v1/conversations/:id/messages` or send a plain-text message using
`POST` on the same path with a JSON `body` and `X-CSRF-Token`. Only the two
members of an accepted connection can read or send messages.

## Manage collaboration projects

Verified members can browse open, unexpired projects at `GET /api/v1/projects`
and view a project at `GET /api/v1/projects/:id`. Publish with
`POST /api/v1/projects`, including at least one role with a capacity and expected
weekly hours. Owners can list their projects at `GET /api/v1/projects/mine`,
edit project details with `PATCH /api/v1/projects/:id`, and close projects with
`POST /api/v1/projects/:id/close`. Writes require the session cookie and CSRF token.

Apply with a JSON `introduction` at `POST /api/v1/project-roles/:id/applications`.
`GET /api/v1/applications` lists your submissions and applications to your projects.
Applicants can withdraw pending submissions at `POST /api/v1/applications/:id/withdraw`.
Project owners can post an `ACCEPTED` or `DECLINED` decision to
`POST /api/v1/applications/:id/decision`. Accepting a submission requires an open,
unexpired project and a place remaining in that role.

## Browse and save opportunities

Verified members can search open listings with `GET /api/v1/opportunities`.
Members with an approved alumni or faculty affiliation can publish at
`POST /api/v1/opportunities` and update their own open listings. Authors can
close their listings even after their publishing eligibility changes.
Bookmark a listing with `PUT /api/v1/opportunities/:id/save` and remove the
bookmark with `DELETE` on the same path. `GET /api/v1/opportunities/saved`
lists your saved listings that are still open and within their deadline.

## Verify academic affiliations

`GET /api/v1/catalog` includes departments. Submit your affiliation to
`POST /api/v1/affiliations` and read its status at the same path with `GET`.
Set `MODERATOR_EMAILS` to comma-separated, authorized DIU addresses. Those
accounts gain review access after email verification. Moderators can see pending
requests at `GET /api/v1/moderation/verifications` and record an approval,
rejection or revocation with a reason at
`POST /api/v1/moderation/verifications/:id/decision`. A moderator cannot review
their own request. Institutional identifiers and evidence references are
available to the submitting member and moderators.

## Submit community reports

Use `POST /api/v1/reports` with a reason and exactly one target ID
(`targetAccountId`, `targetProjectId`, `targetOpportunityId` or `targetMessageId`).
The member must be able to view the target. Reporting a direct message requires
being its recipient in an accepted connection. Each member can have one open
report per target. Configured moderators can view the paginated queue through
`GET /api/v1/moderation/reports`.

Moderators can record a decision with `type` and `notes` at
`POST /api/v1/moderation/reports/:id/decision`. Dismiss a report with
`NO_ACTION`, remove reported content with `REMOVE_CONTENT`, or suspend
an account reported directly with `SUSPEND_ACCOUNT`. A moderator cannot
decide a report they filed or a report targeting them or their content.
The outcome and audit entry are saved together. Use `status=DISMISSED`
or `status=RESOLVED` on the queue endpoint to view past decisions.

## Use an MCP client

While signed in as a verified member, send `POST /api/v1/auth/mcp-token`
with your session cookie and `X-CSRF-Token`. Supply the returned `accessToken`
as `Authorization: Bearer <accessToken>` in a server-side MCP client configured
for Streamable HTTP at `/mcp`. Use HTTPS outside local development.
The token expires after 15 minutes and loses access sooner when its originating
session ends or the member is suspended.

`get_my_profile` reads the signed-in member’s profile. `search_network` takes a
`kind` of `members`, `projects` or `opportunities` and supports `query`, `page`
and `limit`. It applies the website’s search visibility rules.

Tokens are read-only by default. To let a client draft edits, send
`{"allowProfileChanges":true}` when requesting a token. The client can then
call `prepare_my_profile_change` with a `changes` object containing editable
profile fields. The tool returns the exact proposed fields and two API paths.
From the same signed-in session, use `GET` on `previewPath` to review the
proposal. To save it, send `POST` to `approvalPath` with the session cookie and
`X-CSRF-Token`. The approval uses the stored changes and needs no request body.

Proposals expire after five minutes and can be used once. If the profile has
changed since the proposal was created, request a new proposal. This release
supports manual bearer-token configuration and has no ChatGPT OAuth setup.

## Run the HTTP checks

Run `npm test` to compile the backend and check its HTTP responses. The tests
use an automatically assigned local port and do not need a database.
