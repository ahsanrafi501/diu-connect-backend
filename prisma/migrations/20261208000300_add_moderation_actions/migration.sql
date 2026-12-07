CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
ALTER TABLE "Account" ADD COLUMN "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE';

ALTER TYPE "ProjectStatus" ADD VALUE 'REMOVED';
ALTER TYPE "OpportunityStatus" ADD VALUE 'REMOVED';
ALTER TABLE "Message" ADD COLUMN "removedAt" TIMESTAMPTZ(3);

CREATE TYPE "ModerationActionType" AS ENUM ('NO_ACTION', 'REMOVE_CONTENT', 'SUSPEND_ACCOUNT');
CREATE TABLE "ModerationAction" (
    "id" UUID NOT NULL PRIMARY KEY,
    "reportId" UUID NOT NULL REFERENCES "Report"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "moderatorId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "type" "ModerationActionType" NOT NULL,
    "notes" VARCHAR(3000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "ModerationAction_reportId_key" ON "ModerationAction"("reportId");
CREATE INDEX "ModerationAction_moderatorId_idx" ON "ModerationAction"("moderatorId");
