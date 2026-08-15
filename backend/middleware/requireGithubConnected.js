const User = require('../models/User');
const { failure } = require('../utils/apiResponse');

async function requireGithubConnected(req, res, next) {
  const user = await User.findById(req.user.id).select('+githubAccessToken');
  if (!user?.githubAccessToken) {
    return failure(res, 428, 'Connect your GitHub account before importing a repository.');
  }
  next();
}

module.exports = requireGithubConnected;
