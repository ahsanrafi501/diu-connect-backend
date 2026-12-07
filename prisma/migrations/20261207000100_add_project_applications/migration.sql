CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

CREATE TABLE "ProjectApplication" (
    "id" UUID NOT NULL PRIMARY KEY,
    "projectRoleId" UUID NOT NULL,
    "applicantId" UUID NOT NULL,
    "introduction" VARCHAR(3000) NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "appliedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    CONSTRAINT "ProjectApplication_projectRoleId_fkey" FOREIGN KEY ("projectRoleId")
        REFERENCES "ProjectRole"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProjectApplication_applicantId_fkey" FOREIGN KEY ("applicantId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProjectApplication_projectRoleId_applicantId_key"
    ON "ProjectApplication"("projectRoleId", "applicantId");
CREATE INDEX "ProjectApplication_applicantId_status_idx" ON "ProjectApplication"("applicantId", "status");
CREATE INDEX "ProjectApplication_projectRoleId_status_idx" ON "ProjectApplication"("projectRoleId", "status");
