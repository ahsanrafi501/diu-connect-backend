# DIU Connect Backend

DIU Connect is a software engineering final-year project for the Daffodil International University community. It connects students, alumni, and faculty around collaboration projects and career opportunities.

This repository contains the TypeScript and Express backend and its Prisma schema for PostgreSQL. Redis will support temporary verification state. The frontend has its own repository.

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

Create an empty PostgreSQL database, copy `.env.example` to `.env`, and set
`DATABASE_URL` to your database connection string. Then run:

```sh
npm run db:migrate
npm run dev
```

The first migration creates the `Account` table and enforces one account per
normalized `@diu.edu.bd` email. It stores a password hash and the time email
verification completed. Registration and login routes are not connected to
the database yet.

Open `http://localhost:4000/ready` to check whether the API can reach
PostgreSQL and read the migrated `Account` table. It returns HTTP 503 if
the database URL is missing, PostgreSQL is unavailable, or the migration
has not been applied. The `/health` route still checks only whether the
HTTP server responds.

## Run the HTTP checks

Run `npm test` to compile the backend and check its HTTP responses. The tests
use an automatically assigned local port and do not need a database.
