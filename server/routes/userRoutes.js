const express = require('express');
const router = express.Router();
const { validateIds } = require('../utils/validation');
const { toggleBookmark, getBookmarks } = require('../controllers/userController');
const { protect } = require('../middlewares/authMiddleware');

// POST /api/users/bookmark/:storyId
router.post('/bookmark/:storyId', validateIds('storyId'), protect, toggleBookmark);

// GET /api/users/bookmarks
router.get('/bookmarks', protect, getBookmarks);

module.exports = router;
