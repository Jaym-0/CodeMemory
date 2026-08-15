const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const memoryController = require('../controllers/memoryController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);

router.get('/', memoryController.list);
router.get('/search', memoryController.search);

module.exports = router;
