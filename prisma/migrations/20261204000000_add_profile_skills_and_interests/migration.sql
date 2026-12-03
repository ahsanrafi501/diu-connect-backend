CREATE TABLE "Skill" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Interest" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    CONSTRAINT "Interest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProfileSkill" (
    "accountId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    CONSTRAINT "ProfileSkill_pkey" PRIMARY KEY ("accountId", "skillId"),
    CONSTRAINT "ProfileSkill_accountId_fkey" FOREIGN KEY ("accountId")
        REFERENCES "Profile"("accountId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProfileSkill_skillId_fkey" FOREIGN KEY ("skillId")
        REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ProfileInterest" (
    "accountId" UUID NOT NULL,
    "interestId" UUID NOT NULL,
    CONSTRAINT "ProfileInterest_pkey" PRIMARY KEY ("accountId", "interestId"),
    CONSTRAINT "ProfileInterest_accountId_fkey" FOREIGN KEY ("accountId")
        REFERENCES "Profile"("accountId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProfileInterest_interestId_fkey" FOREIGN KEY ("interestId")
        REFERENCES "Interest"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Skill_name_key" ON "Skill"("name");
CREATE UNIQUE INDEX "Interest_name_key" ON "Interest"("name");
CREATE INDEX "ProfileSkill_skillId_idx" ON "ProfileSkill"("skillId");
CREATE INDEX "ProfileInterest_interestId_idx" ON "ProfileInterest"("interestId");

INSERT INTO "Skill" ("id", "name") VALUES
    ('10000000-0000-4000-8000-000000000001', 'TypeScript'),
    ('10000000-0000-4000-8000-000000000002', 'JavaScript'),
    ('10000000-0000-4000-8000-000000000003', 'Python'),
    ('10000000-0000-4000-8000-000000000004', 'React'),
    ('10000000-0000-4000-8000-000000000005', 'Next.js'),
    ('10000000-0000-4000-8000-000000000006', 'Node.js'),
    ('10000000-0000-4000-8000-000000000007', 'UI Design'),
    ('10000000-0000-4000-8000-000000000008', 'Business Planning'),
    ('10000000-0000-4000-8000-000000000009', 'Marketing'),
    ('10000000-0000-4000-8000-000000000010', 'Research');

INSERT INTO "Interest" ("id", "name") VALUES
    ('20000000-0000-4000-8000-000000000001', 'Entrepreneurship'),
    ('20000000-0000-4000-8000-000000000002', 'Web Development'),
    ('20000000-0000-4000-8000-000000000003', 'Research'),
    ('20000000-0000-4000-8000-000000000004', 'Career Development'),
    ('20000000-0000-4000-8000-000000000005', 'Design'),
    ('20000000-0000-4000-8000-000000000006', 'Community Learning');
