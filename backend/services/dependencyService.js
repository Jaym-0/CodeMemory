const path = require('path');
const User = require('../models/User');
const DependencyGraph = require('../models/DependencyGraph');
const projectRepo = require('../repositories/projectRepository');
const github = require('./githubService');
const cache = require('../utils/cache');
const { decrypt } = require('../utils/encryption');

class DependencyError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const SUPPORTED_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const MAX_FILES_SCANNED = 150; // caps GitHub API calls + parsing time per build
const MAX_FILE_BYTES = 60000; // skip unusually large generated/bundled files

// Matches: import ... from 'x'; import 'x'; export ... from 'x'; require('x')
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function isRelativeImport(spec) {
  return spec.startsWith('./') || spec.startsWith('../');
}

/** Resolves a relative import spec against the importing file's path to a repo-relative path. */
function resolveImportPath(fromFilePath, importSpec, knownPaths) {
  const fromDir = path.posix.dirname(fromFilePath);
  const resolved = path.posix.normalize(path.posix.join(fromDir, importSpec));

  // The import likely omits an extension and/or targets an index file - try common variants.
  const candidates = [
    resolved,
    ...[...SUPPORTED_EXTENSIONS].map((ext) => `${resolved}${ext}`),
    ...[...SUPPORTED_EXTENSIONS].map((ext) => path.posix.join(resolved, `index${ext}`)),
  ];
  return candidates.find((c) => knownPaths.has(c)) || null;
}

async function getDecryptedTokenForUser(userId) {
  const user = await User.findById(userId).select('+githubAccessToken');
  if (!user?.githubAccessToken) {
    throw new DependencyError('GitHub is not connected for this user.', 428);
  }
  return decrypt(user.githubAccessToken);
}

/** Kicks off (or resets) a build; actual work happens in `runBuild`, invoked by the worker. */
async function requestBuild(projectId) {
  const graph = await DependencyGraph.findOneAndUpdate(
    { project: projectId },
    { status: 'pending', error: null },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return graph;
}

async function runBuild(projectId, userId) {
  const graphDoc = await DependencyGraph.findOneAndUpdate(
    { project: projectId },
    { status: 'building' },
    { upsert: true, new: true }
  );

  try {
    const repository = await projectRepo.findRepositoryByProject(projectId);
    if (!repository) throw new DependencyError('Repository not found.', 404);

    const accessToken = await getDecryptedTokenForUser(userId);

    const sourceFiles = repository.fileTree
      .filter(
        (e) =>
          e.type === 'blob' &&
          SUPPORTED_EXTENSIONS.has(path.posix.extname(e.path)) &&
          !e.path.includes('node_modules/') &&
          (e.size || 0) <= MAX_FILE_BYTES
      )
      .slice(0, MAX_FILES_SCANNED);

    const knownPaths = new Set(repository.fileTree.filter((e) => e.type === 'blob').map((e) => e.path));

    const nodes = sourceFiles.map((f) => ({ path: f.path }));
    const edges = [];

    for (const file of sourceFiles) {
      let content;
      try {
        content = await github.fetchFileContent(
          accessToken,
          repository.owner,
          repository.name,
          file.path,
          repository.defaultBranch
        );
      } catch {
        continue; // skip unreadable files rather than failing the whole build
      }

      for (const match of content.matchAll(IMPORT_RE)) {
        const spec = match[1] || match[2];
        if (!spec || !isRelativeImport(spec)) continue; // skip npm packages - not part of this repo's graph

        const resolved = resolveImportPath(file.path, spec, knownPaths);
        if (resolved && resolved !== file.path) {
          edges.push({ from: file.path, to: resolved });
        }
      }
    }

    graphDoc.nodes = nodes;
    graphDoc.edges = edges;
    graphDoc.status = 'ready';
    graphDoc.error = null;
    graphDoc.filesScanned = sourceFiles.length;
    graphDoc.truncated =
      repository.fileTree.filter(
        (e) => e.type === 'blob' && SUPPORTED_EXTENSIONS.has(path.posix.extname(e.path))
      ).length > MAX_FILES_SCANNED;
    graphDoc.generatedAt = new Date();
    await graphDoc.save();

    await cache.invalidatePrefix(`cache:depgraph:${projectId}`);
    return graphDoc;
  } catch (err) {
    graphDoc.status = 'failed';
    graphDoc.error = err.message;
    await graphDoc.save();
    await cache.invalidatePrefix(`cache:depgraph:${projectId}`); // clear so the failed status isn't masked by a stale cached 'building' response
    throw err;
  }
}

async function getGraph(projectId) {
  const graph = await DependencyGraph.findOne({ project: projectId }).lean();
  return graph || { status: 'pending', nodes: [], edges: [] };
}

module.exports = { DependencyError, requestBuild, runBuild, getGraph, MAX_FILES_SCANNED };
