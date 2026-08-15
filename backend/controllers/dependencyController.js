const Project = require('../models/Project');
const dependencyService = require('../services/dependencyService');
const { dependencyGraphQueue } = require('../jobs/queues');
const cache = require('../utils/cache');
const { success, failure } = require('../utils/apiResponse');

async function assertOwnership(req, res) {
  const project = await Project.findOne({ _id: req.params.projectId, owner: req.user.id });
  if (!project) {
    failure(res, 404, 'Project not found.');
    return null;
  }
  return project;
}

async function build(req, res, next) {
  try {
    if (!(await assertOwnership(req, res))) return;
    const graph = await dependencyService.requestBuild(req.params.projectId);
    // A rebuild has been requested - the cached graph is stale the moment we say "queued",
    // not just once the worker finishes, so clear it now rather than waiting out the TTL.
    await cache.invalidatePrefix(`cache:depgraph:${req.params.projectId}`);
    await dependencyGraphQueue.add('build-graph', {
      projectId: req.params.projectId,
      userId: req.user.id,
    });
    return success(res, 202, { status: graph.status, message: 'Dependency graph build queued.' });
  } catch (err) {
    return next(err);
  }
}

async function getGraph(req, res, next) {
  try {
    const project = await assertOwnership(req, res);
    if (!project) return;
    const graph = await cache.withCache(`cache:depgraph:${project._id}`, 300, () =>
      dependencyService.getGraph(project._id)
    );
    return success(res, 200, { graph });
  } catch (err) {
    return next(err);
  }
}

module.exports = { build, getGraph };
