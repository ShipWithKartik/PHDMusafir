const mongoose = require('mongoose');

/** True when `id` is a 24-character hex MongoDB ObjectId string. */
const isObjectId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id) && mongoose.isValidObjectId(id);

/**
 * Route middleware: reject malformed ids in req.params before they reach
 * Mongoose (which would otherwise throw a CastError and answer HTTP 500).
 *   router.get('/:id', validateIds('id'), handler)
 */
const validateIds = (...names) => (req, res, next) => {
  for (const name of names) {
    if (req.params[name] !== undefined && !isObjectId(req.params[name])) {
      return res.status(400).json({ success: false, message: `Invalid ${name}` });
    }
  }
  next();
};

/** Escape user input so it matches literally inside a RegExp / $regex. */
const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ── Password policy ─────────────────────────────────────── */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890',
  'qwerty123', 'qwertyuiop', 'iloveyou1', 'abc12345', 'admin123', 'welcome1',
  'letmein1', 'football1', 'monkey123', '11111111', '00000000', 'aaaaaaaa',
]);

/** Returns an error message, or null when the password is acceptable. */
const passwordProblem = (pw) => {
  if (typeof pw !== 'string') return 'Password must be text';
  if (pw.length < 8) return 'Password must be at least 8 characters';
  if (pw.length > 128) return 'Password cannot exceed 128 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number';
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'This password is too common — please choose another';
  return null;
};

/* ── Display names ───────────────────────────────────────── */
const RESERVED_NAMES = new Set(['admin', 'administrator', 'journal_admin', 'phdmusafir', 'moderator', 'support', 'root']);

/** Returns an error message, or null when the display name is acceptable. */
const nameProblem = (name) => {
  if (typeof name !== 'string') return 'Name must be text';
  const n = name.trim().toLowerCase();
  if (n.includes('@')) return 'Name cannot contain "@" — use your e-mail only in the e-mail field';
  if (RESERVED_NAMES.has(n)) return 'This name is reserved';
  return null;
};

module.exports = { isObjectId, validateIds, escapeRegex, passwordProblem, nameProblem };

/**
 * Pagination from ?page=&limit= .
 * - limit is clamped to 1…100 when given;
 * - without ?limit the list is capped at 500 items (a safety ceiling so a
 *   growing collection can never be dumped in one response).
 * Use with:  query.skip(p.skip).limit(p.limit)  and  meta(total)
 */
const getPagination = (query = {}) => {
  const hasLimit = query.limit !== undefined;
  const limit = hasLimit ? Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100) : 500;
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  return {
    page,
    limit,
    skip: (page - 1) * limit,
    meta: (total) => ({ page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) }),
  };
};

module.exports.getPagination = getPagination;
