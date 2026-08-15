const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const requireGithubConnected = require('../middleware/requireGithubConnected');
const { createUserRateLimiter } = require('../middleware/rateLimiters');
const documentationController = require('../controllers/documentationController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);

// Each generation call is an LLM request - was previously unlimited.
const generateLimiter = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many documentation generation requests. Try again in a few minutes.',
});

router.get('/', documentationController.list);
router.get('/:docId', documentationController.getOne);

router.post('/readme', generateLimiter, requireGithubConnected, documentationController.generateReadme);
router.post('/folder', generateLimiter, requireGithubConnected, documentationController.generateFolderDoc);
router.post('/file', generateLimiter, requireGithubConnected, documentationController.generateFileDoc);

module.exports = router;
