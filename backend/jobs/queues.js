const { Queue } = require('bullmq');
const connection = require('../config/redis');

const defaultJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 60 * 60 * 24 }, // keep 24h for debugging, then GC
  removeOnFail: { age: 60 * 60 * 24 * 7 },
};

// One job = "pull commit history for this repository and enqueue analysis for each"
const commitBackfillQueue = new Queue('commit-backfill', {
  connection,
  defaultJobOptions,
});

// One job = "fetch full diff for one commit + call the LLM + store the result"
const commitAnalysisQueue = new Queue('commit-analysis', {
  connection,
  defaultJobOptions,
});

// One job = "scan a repo's source files, parse imports, build the dependency graph"
const dependencyGraphQueue = new Queue('dependency-graph', {
  connection,
  defaultJobOptions,
});

module.exports = { commitBackfillQueue, commitAnalysisQueue, dependencyGraphQueue };
