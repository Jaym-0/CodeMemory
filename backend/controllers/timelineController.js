const Project = require('../models/Project');
const timelineService = require('../services/timelineService');
const cache = require('../utils/cache');
const { success, failure } = require('../utils/apiResponse');

async function getTimeline(req, res, next) {
  try {
    const project = await Project.findOne({ _id: req.params.projectId, owner: req.user.id });
    if (!project) return failure(res, 404, 'Project not found.');

    const minImportance =
      req.query.minImportance !== undefined ? parseFloat(req.query.minImportance) : undefined;

    // Ownership is already confirmed above, so a projectId-only key is safe here.
    const events = await cache.withCache(
      `cache:timeline:${project._id}:${minImportance ?? 'default'}`,
      60,
      () => timelineService.getTimeline(project._id, { minImportance })
    );
    return success(res, 200, { events });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getTimeline };
