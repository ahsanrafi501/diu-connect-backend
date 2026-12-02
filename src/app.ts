import express from 'express';
import { createRegistrationHandler } from './auth/registration-controller.js';
import type { Register } from './auth/registration-service.js';
import { handleError, notFound } from './middleware/errors.js';

export function createApp(checkReadiness?: () => Promise<void>, register?: Register) {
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

  app.use(notFound);
  app.use(handleError);
  return app;
}

export const app = createApp();
