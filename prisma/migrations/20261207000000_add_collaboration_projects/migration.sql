CREATE TYPE "ProjectStatus" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "Project" (
    "id" UUID NOT NULL PRIMARY KEY,
    "ownerId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(10000) NOT NULL,
    "stage" VARCHAR(50) NOT NULL,
    "compensationKind" VARCHAR(50) NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ProjectRole" (
    "id" UUID NOT NULL PRIMARY KEY,
    "projectId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "capacity" INTEGER NOT NULL CHECK ("capacity" BETWEEN 1 AND 100),
    "expectedHours" DECIMAL(5,2) NOT NULL CHECK ("expectedHours" BETWEEN 0.5 AND 168),
    CONSTRAINT "ProjectRole_projectId_fkey" FOREIGN KEY ("projectId")
        REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ProjectRoleSkill" (
    "projectRoleId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY ("projectRoleId", "skillId"),
    CONSTRAINT "ProjectRoleSkill_projectRoleId_fkey" FOREIGN KEY ("projectRoleId")
        REFERENCES "ProjectRole"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProjectRoleSkill_skillId_fkey" FOREIGN KEY ("skillId")
        REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Project_status_createdAt_idx" ON "Project"("status", "createdAt");
CREATE INDEX "Project_ownerId_createdAt_idx" ON "Project"("ownerId", "createdAt");
CREATE INDEX "ProjectRole_projectId_idx" ON "ProjectRole"("projectId");
CREATE INDEX "ProjectRoleSkill_skillId_idx" ON "ProjectRoleSkill"("skillId");
