import { createClient } from 'redis';

export function createRedis(url: string) {
  const client = createClient({
    url,
    socket: { connectTimeout: 2_000 },
    commandOptions: { timeout: 2_000 },
    disableOfflineQueue: true,
  });

  let unavailableReported = false;
  client.on('error', () => {
    if (unavailableReported) return;
    unavailableReported = true;
    console.error('Redis connection is unavailable');
  });
  client.on('ready', () => {
    unavailableReported = false;
  });

  return client;
}
