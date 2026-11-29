export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const rawPort = env.PORT ?? '4000';
  const port = Number(rawPort);

  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const databaseUrl = env.DATABASE_URL?.trim() || undefined;
  if (databaseUrl) {
    const protocol = URL.parse(databaseUrl)?.protocol;
    if (protocol !== 'postgresql:' && protocol !== 'postgres:') {
      throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
    }
  }

  const redisUrl = env.REDIS_URL?.trim() || undefined;
  if (redisUrl) {
    const url = URL.parse(redisUrl);
    if (!url?.hostname || (url.protocol !== 'redis:' && url.protocol !== 'rediss:')) {
      throw new Error('REDIS_URL must be a Redis connection URL.');
    }
  }

  return { port, databaseUrl, redisUrl };
}
