const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const githubAuthController = require('../controllers/githubAuthController');

const router = express.Router();

// authenticated JSON call - returns the URL to navigate to
router.get('/oauth/url', requireAuth, githubAuthController.getAuthorizeUrl);

// unauthenticated - GitHub redirects the raw browser here; identity comes from signed `state`
router.get('/oauth/callback', githubAuthController.handleCallback);

router.get('/status', requireAuth, githubAuthController.status);

module.exports = router;
