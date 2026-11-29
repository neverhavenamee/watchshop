import { createApp } from './app.js';
import { loadConfig } from './config/index.js';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const server = createApp().listen(config.port, (error) => {
  if (error) {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
  console.log(`API listening on port ${config.port}`);
});

// Containers are stopped with SIGTERM: finish open requests before exiting.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
  });
}
