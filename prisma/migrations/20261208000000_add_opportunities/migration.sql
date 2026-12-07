CREATE TYPE "OpportunityStatus" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "Opportunity" (
    "id" UUID NOT NULL PRIMARY KEY,
    "authorId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(10000) NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "eligibility" VARCHAR(3000) NOT NULL,
    "deadline" TIMESTAMPTZ(3),
    "applicationUrl" VARCHAR(2048),
    "status" "OpportunityStatus" NOT NULL DEFAULT 'OPEN',
    "locationMode" VARCHAR(50) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Opportunity_authorId_fkey" FOREIGN KEY ("authorId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "OpportunitySkill" (
    "opportunityId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    PRIMARY KEY ("opportunityId", "skillId"),
    CONSTRAINT "OpportunitySkill_opportunityId_fkey" FOREIGN KEY ("opportunityId")
        REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OpportunitySkill_skillId_fkey" FOREIGN KEY ("skillId")
        REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "SavedOpportunity" (
    "accountId" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "savedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("accountId", "opportunityId"),
    CONSTRAINT "SavedOpportunity_accountId_fkey" FOREIGN KEY ("accountId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SavedOpportunity_opportunityId_fkey" FOREIGN KEY ("opportunityId")
        REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Opportunity_status_createdAt_idx" ON "Opportunity"("status", "createdAt");
CREATE INDEX "Opportunity_authorId_createdAt_idx" ON "Opportunity"("authorId", "createdAt");
CREATE INDEX "OpportunitySkill_skillId_idx" ON "OpportunitySkill"("skillId");
CREATE INDEX "SavedOpportunity_accountId_savedAt_idx" ON "SavedOpportunity"("accountId", "savedAt");
CREATE INDEX "SavedOpportunity_opportunityId_idx" ON "SavedOpportunity"("opportunityId");
