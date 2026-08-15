const User = require('../models/User');
const projectRepo = require('../repositories/projectRepository');
const github = require('./githubService');
const cache = require('../utils/cache');
const { encrypt, decrypt } = require('../utils/encryption');
const { serverUrl, githubWebhookSecret } = require('../config/env');

class ProjectError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function getDecryptedGithubToken(userId) {
  const user = await User.findById(userId).select('+githubAccessToken');
  if (!user?.githubAccessToken) {
    throw new ProjectError('Connect your GitHub account first.', 428); // 428 Precondition Required
  }
  return decrypt(user.githubAccessToken);
}

async function saveGithubToken(userId, rawAccessToken) {
  await User.findByIdAndUpdate(userId, { githubAccessToken: encrypt(rawAccessToken) });
}

async function listProjects(userId, pagination) {
  return projectRepo.findProjectsByOwner(userId, pagination);
}

async function getProject(userId, projectId) {
  const project = await projectRepo.findProjectById(projectId, userId);
  if (!project) throw new ProjectError('Project not found.', 404);
  const repository = await projectRepo.findRepositoryByProject(project._id);
  return { project, repository };
}

/**
 * Imports a new project from a GitHub repo identifier ("owner/repo" or a URL).
 * Fetches metadata + languages + file tree + README synchronously (Phase 3
 * moves the expensive analysis step to a BullMQ job; this step is comparatively cheap).
 */
async function importProject(userId, repoIdentifier) {
  const accessToken = await getDecryptedGithubToken(userId);
  const { owner, repo } = github.parseRepoIdentifier(repoIdentifier);

  const metadata = await github.fetchRepoMetadata(accessToken, owner, repo);

  const project = await projectRepo.createProject({
    ownerId: userId,
    name: metadata.name,
    description: metadata.description || '',
  });

  try {
    const [languages, treeResult, readme] = await Promise.all([
      github.fetchLanguages(accessToken, owner, repo),
      github.fetchFileTree(accessToken, owner, repo, metadata.default_branch),
      github.fetchReadme(accessToken, owner, repo),
    ]);

    await projectRepo.upsertRepository(project._id, {
      githubId: metadata.id,
      owner: metadata.owner.login,
      name: metadata.name,
      fullName: metadata.full_name,
      htmlUrl: metadata.html_url,
      defaultBranch: metadata.default_branch,
      isPrivate: metadata.private,
      description: metadata.description || '',
      stars: metadata.stargazers_count,
      languages,
      fileTree: treeResult.entries,
      fileTreeTruncated: treeResult.truncated,
      readmeContent: readme,
      syncStatus: 'synced',
      syncError: null,
      lastSyncedAt: new Date(),
    });

    project.status = 'ready';
    project.stats.totalFiles = treeResult.entries.filter((e) => e.type === 'blob').length;
    await project.save();

    // Best-effort: only works if SERVER_URL is publicly reachable (not localhost).
    if (!/localhost|127\.0\.0\.1/.test(serverUrl)) {
      await github.registerWebhook(
        accessToken,
        metadata.owner.login,
        metadata.name,
        `${serverUrl}/api/webhooks/github`,
        githubWebhookSecret
      );
    }

    // Backfill recent commit history so there's data to explore immediately;
    // each commit's full analysis happens asynchronously via the queue.
    const repository = await projectRepo.findRepositoryByProject(project._id);
    const commitService = require('./commitService'); // required lazily to avoid a require cycle
    await commitService.backfillCommits(userId, project, repository);

    // Best-effort: an architecture overview + folder summaries give the RAG chat
    // something to answer with even before any commits finish analyzing.
    try {
      const architectureService = require('./architectureService');
      await architectureService.generateArchitectureMemories(project, repository);
    } catch (err) {
      console.error(`[project] architecture memory generation failed for ${project._id}:`, err.message);
    }
  } catch (err) {
    await projectRepo.updateProjectStatus(project._id, 'error', err.message);
    throw err;
  }

  return getProject(userId, project._id);
}

async function refreshProject(userId, projectId) {
  const { project, repository } = await getProject(userId, projectId);
  if (!repository) throw new ProjectError('Repository has not finished importing yet.', 409);

  const accessToken = await getDecryptedGithubToken(userId);

  try {
    const [metadata, languages, treeResult, readme] = await Promise.all([
      github.fetchRepoMetadata(accessToken, repository.owner, repository.name),
      github.fetchLanguages(accessToken, repository.owner, repository.name),
      github.fetchFileTree(
        accessToken,
        repository.owner,
        repository.name,
        repository.defaultBranch
      ),
      github.fetchReadme(accessToken, repository.owner, repository.name),
    ]);

    await projectRepo.upsertRepository(project._id, {
      description: metadata.description || '',
      stars: metadata.stargazers_count,
      languages,
      fileTree: treeResult.entries,
      fileTreeTruncated: treeResult.truncated,
      readmeContent: readme,
      syncStatus: 'synced',
      syncError: null,
      lastSyncedAt: new Date(),
    });

    project.status = 'ready';
    project.errorMessage = null;
    project.stats.totalFiles = treeResult.entries.filter((e) => e.type === 'blob').length;
    await project.save();

    // Pick up any new commits since the last sync (existing shas are skipped).
    const commitService = require('./commitService');
    await commitService.backfillCommits(userId, project, repository);
  } catch (err) {
    await projectRepo.updateProjectStatus(project._id, 'error', err.message);
    await cache.invalidateProjectCaches(project._id);
    throw err;
  }

  await cache.invalidateProjectCaches(project._id);
  return getProject(userId, project._id);
}

async function removeProject(userId, projectId) {
  const deleted = await projectRepo.deleteProject(projectId, userId);
  if (!deleted) throw new ProjectError('Project not found.', 404);

  // best-effort cleanup of derived data - a failure here shouldn't block the delete response
  try {
    const memoryService = require('./memoryService');
    await memoryService.deleteMemoriesForProject(deleted._id);
  } catch (err) {
    console.error(`[project] memory cleanup failed for ${deleted._id}:`, err.message);
  }

  // Without this, a cached GET for this project (see projectController.getOne) would keep
  // serving the now-deleted project's data to its former owner until the TTL expires.
  await cache.invalidateProjectCaches(deleted._id);

  return deleted;
}

module.exports = {
  ProjectError,
  saveGithubToken,
  listProjects,
  getProject,
  importProject,
  refreshProject,
  removeProject,
};
