const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const requireGithubConnected = require('../middleware/requireGithubConnected');
const { createUserRateLimiter } = require('../middleware/rateLimiters');
const dependencyController = require('../controllers/dependencyController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);

// Up to 150 sequential GitHub file fetches per build - was previously unlimited.
const buildLimiter = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: 'Too many dependency graph builds. Try again in a few minutes.',
});

router.get('/', dependencyController.getGraph);
router.post('/build', buildLimiter, requireGithubConnected, dependencyController.build);

module.exports = router;
