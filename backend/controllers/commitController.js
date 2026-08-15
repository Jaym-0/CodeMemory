const commitService = require('../services/commitService');
const projectService = require('../services/projectService');
const { success } = require('../utils/apiResponse');

async function list(req, res, next) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const result = await commitService.listCommits(req.user.id, req.params.projectId, {
      page,
      limit,
    });
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const commit = await commitService.getCommit(req.user.id, req.params.projectId, req.params.sha);
    return success(res, 200, { commit });
  } catch (err) {
    return next(err);
  }
}

async function triggerBackfill(req, res, next) {
  try {
    const { project, repository } = await projectService.getProject(
      req.user.id,
      req.params.projectId
    );
    if (!repository) {
      return next(Object.assign(new Error('Repository not ready yet.'), { statusCode: 409 }));
    }
    const result = await commitService.backfillCommits(req.user.id, project, repository);
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

module.exports = { list, getOne, triggerBackfill };
