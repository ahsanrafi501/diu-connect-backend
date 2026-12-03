CREATE TYPE "Visibility" AS ENUM ('MEMBERS', 'CONNECTIONS', 'PRIVATE');

CREATE TABLE "Profile" (
    "accountId" UUID NOT NULL,
    "displayName" VARCHAR(100) NOT NULL,
    "headline" VARCHAR(160),
    "bio" VARCHAR(3000),
    "availabilityHours" DECIMAL(5,2),
    "portfolioUrl" VARCHAR(2048),
    "visibility" "Visibility" NOT NULL DEFAULT 'MEMBERS',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("accountId"),
    CONSTRAINT "Profile_hours_check" CHECK ("availabilityHours" BETWEEN 0 AND 168)
);

CREATE INDEX "Profile_visibility_displayName_idx" ON "Profile"("visibility", "displayName");

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
