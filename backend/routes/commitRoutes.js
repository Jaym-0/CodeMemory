const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const requireGithubConnected = require('../middleware/requireGithubConnected');
const { createUserRateLimiter } = require('../middleware/rateLimiters');
const commitController = require('../controllers/commitController');

// mergeParams so :projectId from the parent mount point is visible here
const router = express.Router({ mergeParams: true });

router.use(requireAuth);

// Each call fetches the full commit list from GitHub and can enqueue many analysis
// jobs (each a GitHub diff fetch + an LLM call) - was previously unlimited.
const backfillLimiter = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: 'Too many sync requests. Try again in a few minutes.',
});

router.get('/', commitController.list);
router.get('/:sha', commitController.getOne);
router.post('/backfill', backfillLimiter, requireGithubConnected, commitController.triggerBackfill);

module.exports = router;
