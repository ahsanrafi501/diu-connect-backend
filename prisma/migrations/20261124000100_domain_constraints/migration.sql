ALTER TABLE "Account" ADD CONSTRAINT "account_institution_email" CHECK (email = lower(email) AND email ~ '^[^@[:space:]]+@diu[.]edu[.]bd$');
ALTER TABLE "Profile" ADD CONSTRAINT "profile_name_nonempty" CHECK (length(btrim("displayName")) >= 2), ADD CONSTRAINT "profile_availability_range" CHECK ("availabilityHours" IS NULL OR "availabilityHours" BETWEEN 0 AND 168), ADD CONSTRAINT "profile_version_positive" CHECK (version > 0);
ALTER TABLE "Affiliation" ADD CONSTRAINT "affiliation_years_valid" CHECK ("startYear" >= 1970 AND ("endYear" IS NULL OR "endYear" >= "startYear"));
ALTER TABLE "ProjectRole" ADD CONSTRAINT "project_role_capacity_positive" CHECK (capacity BETWEEN 1 AND 100), ADD CONSTRAINT "project_role_hours_range" CHECK ("expectedHours" BETWEEN 0.5 AND 168);
ALTER TABLE "Connection" ADD CONSTRAINT "connection_distinct_members" CHECK ("requesterId" <> "recipientId"), ADD CONSTRAINT "connection_pair_canonical" CHECK ("pairKey" = LEAST("requesterId"::text,"recipientId"::text) || ':' || GREATEST("requesterId"::text,"recipientId"::text));
ALTER TABLE "Report" ADD CONSTRAINT "report_exactly_one_target" CHECK (num_nonnulls("targetAccountId","targetProjectId","targetOpportunityId","targetMessageId") = 1);
ALTER TABLE "Message" ADD CONSTRAINT "message_body_nonempty" CHECK (length(btrim(body)) > 0);
