import { createApp } from './app.js';
import { loadConfig } from './config/index.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel });

const db = createDb(config.databaseUrl);

const server = createApp({ logger, db }).listen(config.port, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'failed to start server');
    process.exit(1);
  }
  logger.info({ port: config.port }, 'api listening');
});

// Containers are stopped with SIGTERM: finish open requests before exiting.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await db.$disconnect();
      process.exit(0);
    });
  });
}
