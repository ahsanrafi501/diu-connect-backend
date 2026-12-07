CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

CREATE TABLE "Report" (
    "id" UUID NOT NULL PRIMARY KEY,
    "reporterId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "targetAccountId" UUID REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "targetProjectId" UUID REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "targetOpportunityId" UUID REFERENCES "Opportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "targetMessageId" UUID REFERENCES "Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "reason" VARCHAR(3000) NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Report_exactly_one_target" CHECK (
        num_nonnulls("targetAccountId", "targetProjectId", "targetOpportunityId", "targetMessageId") = 1
    )
);

CREATE INDEX "Report_status_createdAt_idx" ON "Report"("status", "createdAt");

CREATE UNIQUE INDEX "Report_one_open_per_reporter_and_target" ON "Report" (
    "reporterId",
    (CASE WHEN "targetAccountId" IS NOT NULL THEN 1
          WHEN "targetProjectId" IS NOT NULL THEN 2
          WHEN "targetOpportunityId" IS NOT NULL THEN 3 ELSE 4 END),
    (COALESCE("targetAccountId", "targetProjectId", "targetOpportunityId", "targetMessageId"))
) WHERE "status" = 'OPEN';
