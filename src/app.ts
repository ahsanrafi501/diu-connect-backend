import express from 'express';
import { createAffiliationHandlers } from './affiliations/affiliation-controller.js';
import type { AffiliationAccess } from './affiliations/affiliation-repository.js';
import { createEmailVerificationHandler } from './auth/email-verification-controller.js';
import type { VerifyEmail } from './auth/email-verification-service.js';
import { createLoginHandler, type LoginOptions } from './auth/login-controller.js';
import { createRegistrationHandler } from './auth/registration-controller.js';
import type { Register } from './auth/registration-service.js';
import { createSessionHandlers, type SessionAccess } from './auth/session-controller.js';
import { createConnectionHandlers } from './connections/connection-controller.js';
import type { ConnectionAccess } from './connections/connection-repository.js';
import { createMcpRouter, type McpAccess } from './mcp/mcp-controller.js';
import { createMessageHandlers } from './messages/message-controller.js';
import type { MessageAccess } from './messages/message-repository.js';
import { createReportHandlers } from './moderation/report-controller.js';
import type { ReportAccess } from './moderation/report-repository.js';
import { handleError, notFound } from './middleware/errors.js';
import { createOpportunityHandlers } from './opportunities/opportunity-controller.js';
import type { OpportunityAccess } from './opportunities/opportunity-repository.js';
import { createProfileHandlers } from './profiles/profile-controller.js';
import type { ProfileAccess } from './profiles/profile-repository.js';
import { createApplicationHandlers } from './projects/application-controller.js';
import type { ApplicationAccess } from './projects/application-repository.js';
import { createProjectHandlers } from './projects/project-controller.js';
import type { ProjectAccess } from './projects/project-repository.js';

export function createApp(
  checkReadiness?: () => Promise<void>,
  register?: Register,
  verifyEmail?: VerifyEmail,
  login?: LoginOptions & { sessions?: SessionAccess },
  profiles?: ProfileAccess,
  connections?: ConnectionAccess,
  messages?: MessageAccess,
  projects?: ProjectAccess,
  applications?: ApplicationAccess,
  opportunities?: OpportunityAccess,
  affiliations?: AffiliationAccess,
  reports?: ReportAccess,
  mcp?: McpAccess,
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok' });
  });

  app.get('/ready', async (_request, response) => {
    if (checkReadiness) {
      try {
        await checkReadiness();
        response.status(200).json({ status: 'ready' });
        return;
      } catch {
        // A failed probe is reported through the status without exposing connection details.
      }
    }

    response.status(503).json({ status: 'not_ready' });
  });

  app.post('/api/v1/auth/register', createRegistrationHandler(register));
  app.post('/api/v1/auth/verify-email', createEmailVerificationHandler(verifyEmail));
  app.post('/api/v1/auth/login', createLoginHandler(login));
  const sessions = createSessionHandlers(login?.sessions, login?.secureCookie ?? false);
  app.get('/api/v1/auth/me', sessions.current);
  app.post('/api/v1/auth/logout', sessions.logout);
  const profile = createProfileHandlers(login?.sessions, profiles);
  app.get('/api/v1/catalog', profile.catalog);
  app.get('/api/v1/profiles/me', profile.current);
  app.patch('/api/v1/profiles/me', profile.save);
  app.get('/api/v1/profiles', profile.search);
  app.get('/api/v1/profiles/:accountId', profile.detail);
  const connection = createConnectionHandlers(login?.sessions, connections);
  app.get('/api/v1/connections', connection.list);
  app.post('/api/v1/connections', connection.request);
  app.post('/api/v1/connections/:id/response', connection.respond);
  app.delete('/api/v1/connections/:id', connection.remove);
  const message = createMessageHandlers(login?.sessions, messages);
  app.get('/api/v1/conversations/:id/messages', message.list);
  app.post('/api/v1/conversations/:id/messages', message.send);
  const project = createProjectHandlers(login?.sessions, projects);
  app.get('/api/v1/projects/mine', project.mine);
  app.get('/api/v1/projects', project.list);
  app.get('/api/v1/projects/:id', project.detail);
  app.post('/api/v1/projects', project.create);
  app.patch('/api/v1/projects/:id', project.update);
  app.post('/api/v1/projects/:id/close', project.close);
  const application = createApplicationHandlers(login?.sessions, applications);
  app.post('/api/v1/project-roles/:id/applications', application.apply);
  app.get('/api/v1/applications', application.list);
  app.post('/api/v1/applications/:id/withdraw', application.withdraw);
  app.post('/api/v1/applications/:id/decision', application.decide);
  const opportunity = createOpportunityHandlers(login?.sessions, opportunities);
  app.get('/api/v1/opportunities/saved', opportunity.saved);
  app.get('/api/v1/opportunities', opportunity.list);
  app.get('/api/v1/opportunities/:id', opportunity.detail);
  app.post('/api/v1/opportunities', opportunity.create);
  app.patch('/api/v1/opportunities/:id', opportunity.update);
  app.post('/api/v1/opportunities/:id/close', opportunity.close);
  app.put('/api/v1/opportunities/:id/save', opportunity.save);
  app.delete('/api/v1/opportunities/:id/save', opportunity.unsave);
  const affiliation = createAffiliationHandlers(login?.sessions, affiliations);
  app.get('/api/v1/affiliations', affiliation.mine);
  app.post('/api/v1/affiliations', affiliation.submit);
  app.get('/api/v1/moderation/verifications', affiliation.pending);
  app.post('/api/v1/moderation/verifications/:id/decision', affiliation.review);
  const report = createReportHandlers(login?.sessions, reports);
  app.post('/api/v1/reports', report.submit);
  app.get('/api/v1/moderation/reports', report.list);
  app.post('/api/v1/moderation/reports/:id/decision', report.decide);
  if (mcp) app.use(createMcpRouter(login?.sessions, mcp));

  app.use(notFound);
  app.use(handleError);
  return app;
}

export const app = createApp();
