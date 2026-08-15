/**
 * Run this as its own process in production: `node workers/commitAnalysisWorker.js`
 * Separate from the API process so a slow/stuck LLM call never blocks HTTP traffic.
 */
const validateEnv = require('../config/validateEnv');

validateEnv();
require('../models/Project');
require('../models/Repository');
require('../models/Commit');
require('../models/User');

const { Worker } = require('bullmq');
const connection = require('../config/redis');
const connectDB = require('../config/db');
const commitService = require('../services/commitService');
const { queue: queueConfig } = require('../config/env');
const logger = require('../utils/logger');

async function start() {
  await connectDB();

  const worker = new Worker(
    'commit-analysis',
    async (job) => {
      const { commitId, userId } = job.data;
      logger.info({ commitId, jobId: job.id }, 'analyzing commit');
      await commitService.analyzeCommitById(commitId, userId);
    },
    {
      connection,
      concurrency: queueConfig.commitAnalysisConcurrency,
    }
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'commit analysis job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'commit analysis job failed');
  });

  logger.info('commit-analysis worker started');
}

start().catch((err) => {
  logger.error({ err }, 'failed to start commit-analysis worker');
  process.exit(1);
});
