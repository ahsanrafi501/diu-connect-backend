CREATE TYPE "AffiliationKind" AS ENUM ('STUDENT', 'ALUMNUS', 'FACULTY');
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');

CREATE TABLE "Department" (
    "id" UUID NOT NULL PRIMARY KEY,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL
);

CREATE TABLE "Affiliation" (
    "id" UUID NOT NULL PRIMARY KEY,
    "accountId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "departmentId" UUID NOT NULL REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "kind" "AffiliationKind" NOT NULL,
    "institutionalIdentifier" VARCHAR(100),
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    CONSTRAINT "Affiliation_year_order" CHECK ("endYear" IS NULL OR "endYear" >= "startYear")
);

CREATE TABLE "VerificationRequest" (
    "id" UUID NOT NULL PRIMARY KEY,
    "affiliationId" UUID NOT NULL REFERENCES "Affiliation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "reviewerId" UUID REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "evidenceRef" VARCHAR(2048),
    "reviewReason" VARCHAR(2000),
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3)
);

CREATE UNIQUE INDEX "Department_code_key" ON "Department"("code");
CREATE INDEX "Affiliation_accountId_idx" ON "Affiliation"("accountId");
CREATE INDEX "Affiliation_departmentId_idx" ON "Affiliation"("departmentId");
CREATE INDEX "VerificationRequest_status_submittedAt_idx" ON "VerificationRequest"("status", "submittedAt");
CREATE INDEX "VerificationRequest_affiliationId_idx" ON "VerificationRequest"("affiliationId");
CREATE INDEX "VerificationRequest_reviewerId_idx" ON "VerificationRequest"("reviewerId");

INSERT INTO "Department" ("id", "code", "name") VALUES
    ('30000000-0000-4000-8000-000000000001', 'SWE', 'Software Engineering'),
    ('30000000-0000-4000-8000-000000000002', 'CSE', 'Computer Science and Engineering'),
    ('30000000-0000-4000-8000-000000000003', 'BBA', 'Business Administration');
