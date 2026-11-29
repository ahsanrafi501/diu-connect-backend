import 'dotenv/config';
import { createApp } from './app.js';
import { createDatabase } from './config/database.js';
import { readConfig } from './config/env.js';

const { port, databaseUrl } = readConfig();
const database = databaseUrl ? createDatabase(databaseUrl) : undefined;
const checkDatabase = database
  ? async () => {
      await database.$queryRaw`SELECT "id" FROM "Account" LIMIT 0`;
    }
  : undefined;
const app = createApp(checkDatabase);
const server = app.listen(port, () => {
  console.log(`DIU Connect API listening on port ${port}`);
});

let stopping = false;

function shutdown() {
  if (stopping) return;
  stopping = true;

  const deadline = setTimeout(() => {
    console.error('HTTP shutdown timed out');
    server.closeAllConnections();
    process.exit(1);
  }, 10_000);
  deadline.unref();

  server.close((error) => {
    if (error) {
      console.error('HTTP shutdown failed', error);
      process.exitCode = 1;
    }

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
