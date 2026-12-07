import express from 'express';
import type { Router } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import type { AppContext } from './shared/types.js';
import { createServices } from './services/index.js';
import { createApiRouter } from './routes/api.routes.js';
import { errorHandler } from './middleware/error.middleware.js';
import { createMcpRouter } from './mcp/router.js';
export function createApp(
  ctx: AppContext,
  options: { mcpRouter?: (ctx: AppContext) => Router; disableMcp?: boolean } = {},
) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.config.TRUST_PROXY) app.set('trust proxy', ctx.config.TRUST_PROXY);
  app.use(helmet());
  app.use(
    cors({
      origin: ctx.config.APP_ORIGIN,
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'X-CSRF-Token',
        'Authorization',
        'MCP-Protocol-Version',
        'Mcp-Session-Id',
      ],
    }),
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader('X-Request-Id', randomUUID());
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/ready', async (_req, res) => {
    await ctx.prisma.$queryRaw`SELECT 1`;
    await ctx.redis.ping();
    res.json({ status: 'ready' });
  });
  const services = createServices(ctx);
  app.locals.services = services;
  app.locals.context = ctx;
  app.use('/api/v1', createApiRouter(ctx, services));
  if (!options.disableMcp) app.use((options.mcpRouter ?? createMcpRouter)(ctx));
  app.use((_req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }),
  );
  app.use(errorHandler);
  return app;
}
