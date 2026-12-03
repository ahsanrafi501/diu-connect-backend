CREATE TYPE "ConnectionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REMOVED');

CREATE TABLE "Connection" (
    "id" UUID NOT NULL,
    "requesterId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "pairKey" VARCHAR(73) NOT NULL,
    "status" "ConnectionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Connection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Connection_distinct_accounts" CHECK ("requesterId" <> "recipientId"),
    CONSTRAINT "Connection_canonical_pair" CHECK (
        "pairKey" = LEAST("requesterId", "recipientId")::text || ':' || GREATEST("requesterId", "recipientId")::text
    ),
    CONSTRAINT "Connection_requesterId_fkey" FOREIGN KEY ("requesterId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Connection_recipientId_fkey" FOREIGN KEY ("recipientId")
        REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Connection_pairKey_key" ON "Connection"("pairKey");
CREATE INDEX "Connection_requesterId_status_idx" ON "Connection"("requesterId", "status");
CREATE INDEX "Connection_recipientId_status_idx" ON "Connection"("recipientId", "status");
