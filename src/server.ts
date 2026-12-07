import 'dotenv/config';
import { createApp } from './app.js';
import { AffiliationRepository } from './affiliations/affiliation-repository.js';
import { AccountRepository } from './auth/account-repository.js';
import { createEmailVerificationService } from './auth/email-verification-service.js';
import { createLoginService } from './auth/login-service.js';
import { createRegistrationService } from './auth/registration-service.js';
import { createSessionService } from './auth/session-service.js';
import { SessionStore } from './auth/session-store.js';
import { VerificationChallengeStore } from './auth/verification-challenge-store.js';
import { createVerificationMailer } from './auth/verification-mailer.js';
import { createDatabase } from './config/database.js';
import { readConfig } from './config/env.js';
import { createRedis } from './config/redis.js';
import { ConnectionRepository } from './connections/connection-repository.js';
import { McpTokenStore } from './mcp/mcp-token-store.js';
import { ProfileChangeStore } from './mcp/profile-change-store.js';
import { MessageRepository } from './messages/message-repository.js';
import { ReportRepository } from './moderation/report-repository.js';
import { OpportunityRepository } from './opportunities/opportunity-repository.js';
import { ProfileRepository } from './profiles/profile-repository.js';
import { ApplicationRepository } from './projects/application-repository.js';
import { ProjectRepository } from './projects/project-repository.js';

const { port, databaseUrl, redisUrl, smtp, verificationKey, sessionLifetimeSeconds, secureCookie, moderators } = readConfig();
const database = databaseUrl ? createDatabase(databaseUrl) : undefined;
const redis = redisUrl ? createRedis(redisUrl) : undefined;
const accounts = database ? new AccountRepository(database) : undefined;
const challenges = redis ? new VerificationChallengeStore(redis) : undefined;
const sessions = redis ? new SessionStore(redis, sessionLifetimeSeconds) : undefined;
let stopping = false;

if (redis) {
  void redis.connect().catch(() => {
    if (!stopping) console.error('Redis connection could not be established');
  });
}

const checkReadiness = database && redis
  ? async () => {
      if (!redis.isReady) throw new Error('Redis is not ready');
      await Promise.all([
        database.$queryRaw`SELECT "id" FROM "Account" LIMIT 0`,
        database.$queryRaw`SELECT "accountId" FROM "Profile" LIMIT 0`,
        database.$queryRaw`SELECT "accountId" FROM "ProfileSkill" LIMIT 0`,
        database.$queryRaw`SELECT "accountId" FROM "ProfileInterest" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "Connection" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "Conversation" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "Message" LIMIT 0`,
        database.$queryRaw`SELECT r."id" FROM "Project" p JOIN "ProjectRole" r ON r."projectId" = p."id" JOIN "ProjectRoleSkill" s ON s."projectRoleId" = r."id" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "ProjectApplication" LIMIT 0`,
        database.$queryRaw`SELECT o."id" FROM "Opportunity" o JOIN "OpportunitySkill" os ON os."opportunityId" = o."id" JOIN "SavedOpportunity" s ON s."opportunityId" = o."id" LIMIT 0`,
        database.$queryRaw`SELECT v."id" FROM "VerificationRequest" v JOIN "Affiliation" a ON a."id" = v."affiliationId" JOIN "Department" d ON d."id" = a."departmentId" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "Report" LIMIT 0`,
        database.$queryRaw`SELECT "id" FROM "ModerationAction" LIMIT 0`,
        redis.ping(),
      ]);
    }
  : undefined;

const register = accounts && challenges && smtp && verificationKey
  ? createRegistrationService({
      challenges,
      verificationKey,
      hasVerifiedAccount: (email) => accounts.hasVerifiedAccount(email),
      sendVerificationCode: createVerificationMailer(smtp).sendVerificationCode,
    })
  : undefined;

const verifyEmail = accounts && challenges && verificationKey
  ? createEmailVerificationService({ accounts, challenges, verificationKey })
  : undefined;

const login = accounts && sessions
  ? {
      login: createLoginService(accounts, sessions),
      sessions: createSessionService(accounts, sessions, moderators),
      sessionLifetimeSeconds,
      secureCookie,
    }
  : undefined;

const profiles = database ? new ProfileRepository(database) : undefined;
const connections = database ? new ConnectionRepository(database) : undefined;
const messages = database ? new MessageRepository(database) : undefined;
const projects = database ? new ProjectRepository(database) : undefined;
const applications = database ? new ApplicationRepository(database) : undefined;
const opportunities = database ? new OpportunityRepository(database) : undefined;
const affiliations = database ? new AffiliationRepository(database) : undefined;
const reports = database ? new ReportRepository(database) : undefined;
const mcp = accounts && redis && sessions && profiles && projects && opportunities
  ? { accounts, tokens: new McpTokenStore(redis, sessions), profiles, projects, opportunities, profileChanges: new ProfileChangeStore(redis) }
  : undefined;
const app = createApp(checkReadiness, register, verifyEmail, login, profiles, connections, messages, projects, applications, opportunities, affiliations, reports, mcp);
const server = app.listen(port, () => {
  console.log(`DIU Connect API listening on port ${port}`);
});

function shutdown() {
  if (stopping) return;
  stopping = true;

  const deadline = setTimeout(() => {
    console.error('API shutdown timed out');
    server.closeAllConnections();
    process.exit(1);
  }, 10_000);
  deadline.unref();

  server.close((error) => {
    if (error) {
      console.error('HTTP shutdown failed', error);
      process.exitCode = 1;
    }

    if (redis?.isOpen) redis.destroy();

    void Promise.resolve()
      .then(() => database?.$disconnect())
      .catch(() => {
        console.error('Database shutdown failed');
        process.exitCode = 1;
      })
      .finally(() => clearTimeout(deadline));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
