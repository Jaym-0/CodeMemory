/** Run as its own process: `node workers/dependencyGraphWorker.js` */
const validateEnv = require('../config/validateEnv');

validateEnv();

const { Worker } = require('bullmq');
const connection = require('../config/redis');
const connectDB = require('../config/db');
const dependencyService = require('../services/dependencyService');
const logger = require('../utils/logger');

async function start() {
  await connectDB();

  const worker = new Worker(
    'dependency-graph',
    async (job) => {
      const { projectId, userId } = job.data;
      logger.info({ projectId, jobId: job.id }, 'building dependency graph');
      await dependencyService.runBuild(projectId, userId);
    },
    { connection, concurrency: 2 } // lower concurrency - each job makes many GitHub API calls
  );

  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'dependency graph job completed'));
  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'dependency graph job failed'));

  logger.info('dependency-graph worker started');
}

start().catch((err) => {
  logger.error({ err }, 'failed to start dependency-graph worker');
  process.exit(1);
});
