const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const searchController = require('../controllers/searchController');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);
router.get('/', searchController.search);

module.exports = router;
