const { validationResult } = require('express-validator');
const projectService = require('../services/projectService');
const cache = require('../utils/cache');
const { success, failure } = require('../utils/apiResponse');

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    failure(res, 422, 'Validation failed', errors.array());
    return false;
  }
  return true;
}

async function list(req, res, next) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const result = await projectService.listProjects(req.user.id, { page, limit });
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function getOne(req, res, next) {
  try {
    // Cache key is scoped by userId, not just projectId: the ownership check lives
    // inside projectService.getProject, which a naive projectId-only cache key would
    // bypass entirely on a hit - letting a non-owner's request return another user's
    // cached project data. Scoping by userId keeps the cache strictly inside the
    // same authorization boundary the uncached path already enforces.
    const result = await cache.withCache(
      `cache:project:${req.params.id}:${req.user.id}`,
      30,
      () => projectService.getProject(req.user.id, req.params.id)
    );
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function create(req, res, next) {
  if (!handleValidation(req, res)) return;
  try {
    const { repo } = req.body; // "owner/repo" or full GitHub URL
    const result = await projectService.importProject(req.user.id, repo);
    return success(res, 201, result);
  } catch (err) {
    return next(err);
  }
}

async function refresh(req, res, next) {
  try {
    const result = await projectService.refreshProject(req.user.id, req.params.id);
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function remove(req, res, next) {
  try {
    await projectService.removeProject(req.user.id, req.params.id);
    return success(res, 200, { message: 'Project deleted.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = { list, getOne, create, refresh, remove };
