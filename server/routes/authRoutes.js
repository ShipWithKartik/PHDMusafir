const express = require('express');
const router = express.Router();
const { register, login, getMe } = require('../controllers/authController');
const { protect } = require('../middlewares/authMiddleware');
const { loginAccountLimiter, authIpLimiter } = require('../middlewares/rateLimit');

// POST /api/auth/register — create a new account
router.post('/register', authIpLimiter, register);

// POST /api/auth/login    — login & receive JWT (failed attempts are rate-limited per account)
router.post('/login', authIpLimiter, loginAccountLimiter, login);

// GET  /api/auth/me       — get current user profile (protected)
router.get('/me', protect, getMe);

module.exports = router;
