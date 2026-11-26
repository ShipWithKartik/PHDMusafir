const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

const tooMany = (message) => (req, res) =>
  res.status(429).json({ success: false, message });

/**
 * Failed logins per account (+ IP): blocks password guessing against one user.
 * Successful logins don't count, so a user who gets it right is never locked out.
 */
const loginAccountLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: num(process.env.LOGIN_MAX_FAILED_PER_ACCOUNT, 5),
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip)}|${email}`;
  },
  handler: tooMany('Too many failed login attempts. Please wait 15 minutes and try again.'),
});

/** All auth requests per IP: slows down credential stuffing and sign-up spam. */
const authIpLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: num(process.env.AUTH_MAX_PER_IP, 100),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany('Too many requests from this network. Please try again later.'),
});

module.exports = { loginAccountLimiter, authIpLimiter };
