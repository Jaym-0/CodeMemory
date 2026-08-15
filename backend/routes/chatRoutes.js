const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { createUserRateLimiter } = require('../middleware/rateLimiters');
const chatController = require('../controllers/chatController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);

// LLM calls are expensive - keep this tighter than the global API limit, keyed per-user
const chatLimiter = createUserRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many questions. Slow down a bit.',
});

router.get('/', chatController.list);
router.get('/:chatId', chatController.getOne);
router.post('/ask', chatLimiter, chatController.validators.ask, chatController.ask);

module.exports = router;
