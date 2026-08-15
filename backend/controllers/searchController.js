const searchService = require('../services/searchService');
const { success } = require('../utils/apiResponse');

async function search(req, res, next) {
  try {
    const { q } = req.query;
    const results = await searchService.search(req.user.id, req.params.projectId, q || '');
    return success(res, 200, results);
  } catch (err) {
    return next(err);
  }
}

module.exports = { search };
