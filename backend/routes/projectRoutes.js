const express = require('express');
const { body } = require('express-validator');
const { requireAuth } = require('../middleware/authMiddleware');
const requireGithubConnected = require('../middleware/requireGithubConnected');
const projectController = require('../controllers/projectController');

const router = express.Router();

router.use(requireAuth);

router.get('/', projectController.list);
router.get('/:id', projectController.getOne);

router.post(
  '/',
  requireGithubConnected,
  [
    body('repo')
      .trim()
      .notEmpty()
      .withMessage('Provide a repo as "owner/repo" or a GitHub URL.'),
  ],
  projectController.create
);

router.post('/:id/refresh', requireGithubConnected, projectController.refresh);
router.delete('/:id', projectController.remove);

module.exports = router;
