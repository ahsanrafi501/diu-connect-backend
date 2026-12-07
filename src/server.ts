import { createClient } from 'redis';
import { loadConfig } from './config/env.js';
import { createPrisma } from './config/database.js';
import { createMailer } from './config/mailer.js';
import { createApp } from './app.js';
const config = loadConfig();
const prisma = createPrisma(config.DATABASE_URL);
const redis = createClient({ url: config.REDIS_URL });
redis.on('error', () => console.error('Redis connection error'));
await Promise.all([prisma.$connect(), redis.connect()]);
const app = createApp({ config, prisma, redis, mailer: createMailer(config) });
const server = app.listen(config.PORT, () =>
  console.log(`DIU Connect API listening on port ${config.PORT}`),
);
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  server.close(async () => {
    await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
    clearTimeout(force);
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
