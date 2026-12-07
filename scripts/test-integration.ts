import EmbeddedPostgres from 'embedded-postgres';
import { RedisMemoryServer } from 'redis-memory-server';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}
const run = (args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Test command failed (${code})`)),
    );
  });
const dir = await mkdtemp(join(tmpdir(), 'diu-connect-tests-'));
const postgres = new EmbeddedPostgres({
  databaseDir: join(dir, 'postgres'),
  user: 'diutest',
  password: 'isolated-test-password',
  port: await freePort(),
  persistent: false,
  onLog: () => {},
  onError: () => {},
});
const redis = new RedisMemoryServer({
  instance: { ip: '127.0.0.1' },
  binary: { version: 'stable' },
});
try {
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase('diu_test');
  const client = postgres.getPgClient();
  await client.connect();
  const result = await client.query('SHOW port');
  await client.end();
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DIU_INTEGRATION_TEST: '1',
    DATABASE_URL: `postgresql://diutest:isolated-test-password@127.0.0.1:${result.rows[0].port}/diu_test`,
    REDIS_URL: `redis://${await redis.getHost()}:${await redis.getPort()}`,
    MCP_PUBLIC_URL: 'http://localhost:4000',
    APP_ORIGIN: 'http://localhost:3000',
  };
  await run(['node_modules/prisma/build/index.js', 'generate'], env);
  await run(['node_modules/prisma/build/index.js', 'migrate', 'deploy'], env);
  await run(['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], env);
} finally {
  await redis.stop();
  await postgres.stop();
  await rm(dir, { recursive: true, force: true });
}
