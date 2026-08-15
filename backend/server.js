const validateEnv = require('./config/validateEnv');

validateEnv(); // fail fast on misconfiguration, before touching the DB or opening a port

const app = require('./app');
const connectDB = require('./config/db');
const { port } = require('./config/env');
const logger = require('./utils/logger');

async function start() {
  await connectDB();
  const server = app.listen(port, () => {
    logger.info({ port }, 'CodeMemory AI backend listening');
  });

  // Give in-flight requests a chance to finish rather than dropping them on deploy/restart.
  const shutdown = (signal) => {
    logger.info({ signal }, 'shutting down gracefully');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref(); // force-exit if close() hangs
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error({ err }, 'failed to start server');
  process.exit(1);
});
