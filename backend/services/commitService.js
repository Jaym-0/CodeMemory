const Commit = require('../models/Commit');
const Project = require('../models/Project');
const User = require('../models/User');
const github = require('./githubService');
const aiService = require('./aiService');
const { decrypt } = require('../utils/encryption');
const { truncateFilesForAnalysis } = require('../utils/diffTruncation');
const { commitAnalysisQueue } = require('../jobs/queues');

const BACKFILL_COMMIT_COUNT = 1; // Phase 3 default; make configurable per-project later

class CommitError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function getDecryptedTokenForUser(userId) {
  const user = await User.findById(userId).select('+githubAccessToken');
  if (!user?.githubAccessToken) {
    throw new CommitError('GitHub is not connected for this user.', 428);
  }
  return decrypt(user.githubAccessToken);
}

/**
 * Pulls the most recent commits for a repo, upserts lightweight Commit records
 * (message/author/date only - no diff yet), and enqueues a full analysis job for
 * each one that isn't already analyzed. Called on project import and on-demand.
 */
async function backfillCommits(userId, project, repository) {
  const accessToken = await getDecryptedTokenForUser(userId);

  const commits = await github.fetchCommitList(accessToken, repository.owner, repository.name, {
    branch: repository.defaultBranch,
    perPage: BACKFILL_COMMIT_COUNT,
  });

  const enqueued = [];
  for (const c of commits) {
    const existing = await Commit.findOne({ repository: repository._id, sha: c.sha });
    if (existing) continue; // already known, skip re-ingesting

    const commitDoc = await Commit.create({
      project: project._id,
      repository: repository._id,
      sha: c.sha,
      message: c.message,
      htmlUrl: c.htmlUrl,
      author: c.author,
      committedAt: c.committedAt,
      analysisStatus: 'pending',
    });

    await commitAnalysisQueue.add('analyze-commit', {
      commitId: commitDoc._id.toString(),
      userId,
    });
    enqueued.push(commitDoc._id);
  }

  return { found: commits.length, newlyQueued: enqueued.length };
}

/**
 * Worker-side: fetches full diff for one commit and runs it through the LLM.
 * Idempotent-ish - safe to re-run on a commit (overwrites prior analysis).
 */
async function analyzeCommitById(commitId, userId) {
  const commit = await Commit.findById(commitId).populate('repository');
  if (!commit) throw new CommitError('Commit not found.', 404);

  commit.analysisStatus = 'analyzing';
  await commit.save();

  try {
    const accessToken = await getDecryptedTokenForUser(userId);
    const detail = await github.fetchCommitDetail(
      accessToken,
      commit.repository.owner,
      commit.repository.name,
      commit.sha
    );

    const truncatedFiles = truncateFilesForAnalysis(detail.files);

    const analysis = await aiService.analyzeCommit({
      message: commit.message,
      author: commit.author,
      files: truncatedFiles,
    });

    commit.filesChanged = detail.files.map((f) => ({
      path: f.path,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch.slice(0, 2000), // keep for UI display, same cap as analysis input
    }));
    commit.stats = detail.stats;
    commit.aiAnalysis = {
      ...analysis,
      model: process.env.AI_PROVIDER === 'gemini' ? 'gemini' : 'openai',
      generatedAt: new Date(),
    };
    commit.analysisStatus = 'analyzed';
    commit.analysisError = null;
    await commit.save();

    await Project.findByIdAndUpdate(commit.project, { $inc: { 'stats.totalCommitsAnalyzed': 1 } });

    // Turn the analysis into a searchable Memory. Non-fatal if it fails - the
    // commit analysis itself already succeeded and is visible in the UI either way.
    try {
      const memoryService = require('./memoryService');
      const cache = require('../utils/cache');
      const memory = await memoryService.createMemoryFromCommit(commit);
      await Project.findByIdAndUpdate(commit.project, { $inc: { 'stats.totalMemories': 1 } });
      await cache.invalidatePrefix(`cache:timeline:${commit.project}`); // new memory changes the timeline
      return { commit, memory };
    } catch (memoryErr) {
      console.error(`[commit-analysis] memory creation failed for ${commit.sha}:`, memoryErr.message);
      return { commit };
    }
  } catch (err) {
    commit.analysisStatus = 'failed';
    commit.analysisError = err.message;
    await commit.save();
    throw err;
  }
}

async function listCommits(userId, projectId, { page = 1, limit = 20 } = {}) {
  const project = await Project.findOne({ _id: projectId, owner: userId });
  if (!project) throw new CommitError('Project not found.', 404);

  const skip = (page - 1) * limit;
  const [commits, total] = await Promise.all([
    Commit.find({ project: project._id }).sort({ committedAt: -1 }).skip(skip).limit(limit).lean(),
    Commit.countDocuments({ project: project._id }),
  ]);

  return { commits, total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function getCommit(userId, projectId, sha) {
  const project = await Project.findOne({ _id: projectId, owner: userId });
  if (!project) throw new CommitError('Project not found.', 404);

  const commit = await Commit.findOne({ project: project._id, sha });
  if (!commit) throw new CommitError('Commit not found.', 404);
  return commit;
}

module.exports = {
  CommitError,
  backfillCommits,
  analyzeCommitById,
  listCommits,
  getCommit,
};
