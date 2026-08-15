const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const timelineController = require('../controllers/timelineController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);
router.get('/', timelineController.getTimeline);

module.exports = router;
