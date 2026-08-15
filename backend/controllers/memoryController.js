const memoryService = require('../services/memoryService');
const { success } = require('../utils/apiResponse');

async function list(req, res, next) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const result = await memoryService.listMemories(req.params.projectId, { page, limit });
    return success(res, 200, result);
  } catch (err) {
    return next(err);
  }
}

async function search(req, res, next) {
  try {
    const { q, topK } = req.query;
    if (!q || !q.trim()) {
      return success(res, 200, { memories: [] });
    }
    const memories = await memoryService.searchMemories(
      req.params.projectId,
      q,
      Math.min(parseInt(topK, 10) || 6, 20)
    );
    return success(res, 200, { memories });
  } catch (err) {
    return next(err);
  }
}

module.exports = { list, search };
