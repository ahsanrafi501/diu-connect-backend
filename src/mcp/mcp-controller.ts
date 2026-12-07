import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router } from 'express';
import { z } from 'zod';
import type { AccountRepository } from '../auth/account-repository.js';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import type { OpportunityAccess } from '../opportunities/opportunity-repository.js';
import type { ProfileAccess } from '../profiles/profile-repository.js';
import type { ProjectAccess } from '../projects/project-repository.js';
import type { McpTokenStore } from './mcp-token-store.js';

export interface McpAccess {
  accounts: Pick<AccountRepository, 'findVerifiedAccount'>;
  tokens: Pick<McpTokenStore, 'issue' | 'findAccountId'>;
  profiles: Pick<ProfileAccess, 'findOwn' | 'searchVisible'>;
  projects: Pick<ProjectAccess, 'list'>;
  opportunities: Pick<OpportunityAccess, 'list'>;
}

function toolResult(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

function registerReadTools(server: McpServer, access: McpAccess, accountId: string) {
  server.registerTool('get_my_profile', {
    description: 'Read the linked DIU Connect member’s own profile.',
    annotations: { readOnlyHint: true },
  }, async () => toolResult({ profile: await access.profiles.findOwn(accountId) }));

  server.registerTool('search_network', {
    description: 'Search DIU Connect for visible members, open collaboration projects or open opportunities.',
    inputSchema: {
      kind: z.enum(['members', 'projects', 'opportunities']),
      query: z.string().trim().max(100).default(''),
      page: z.number().int().min(1).max(10_000).default(1),
      limit: z.number().int().min(1).max(20).default(10),
    },
    annotations: { readOnlyHint: true },
  }, async ({ kind, query, page, limit }) => {
    const filters = { q: query, page, limit };
    if (kind === 'members') {
      const profiles = await access.profiles.searchVisible(accountId, filters);
      const results = profiles.map(({ accountId, displayName, headline, skills, interests }) => ({
        accountId, displayName, headline,
        skills: skills.map(({ skill }) => skill.name),
        interests: interests.map(({ interest }) => interest.name),
      }));
      return toolResult({ page, limit, results });
    }
    if (kind === 'projects') {
      const projects = await access.projects.list(accountId, filters);
      const results = projects.map(({ id, title, description, stage, roles, expiresAt }) => ({
        id, title, summary: description.slice(0, 500), stage, expiresAt,
        roles: roles.map(({ title }) => title),
      }));
      return toolResult({ page, limit, results });
    }
    const opportunities = await access.opportunities.list(accountId, filters);
    const results = opportunities.map(({ id, title, description, type, deadline, applicationUrl }) => ({
      id, title, summary: description.slice(0, 500), type, deadline, applicationUrl,
    }));
    return toolResult({ page, limit, results });
  });
}

export function createMcpRouter(sessions: SessionAccess | undefined, access: McpAccess) {
  const router = Router();

  router.post('/api/v1/auth/mcp-token', withVerifiedMember(sessions, async (_request, response, _accountId, token) => {
    response.status(201).json({ data: await access.tokens.issue(token) });
  }, true));

  router.use('/mcp', (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    // This endpoint is for server-side clients and accepts no browser origins.
    if (request.headers.origin !== undefined) {
      response.status(403).json({ error: 'Browser origins are not allowed at this endpoint.' });
      return;
    }
    next();
  });

  router.post('/mcp', async (request, response) => {
    const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.get('Authorization') ?? '')?.[1];
    const accountId = bearer ? await access.tokens.findAccountId(bearer) : null;
    if (!accountId || !await access.accounts.findVerifiedAccount(accountId)) {
      response.setHeader('WWW-Authenticate', 'Bearer');
      response.status(401).json({ error: 'A valid DIU Connect MCP token is required.' });
      return;
    }

    const server = new McpServer({ name: 'diu-connect', version: '1.0.0' });
    registerReadTools(server, access, accountId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    response.once('close', () => { void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  });

  router.all('/mcp', (_request, response) => {
    response.status(405).set('Allow', 'POST').json({ error: 'Use POST for MCP requests.' });
  });

  return router;
}
