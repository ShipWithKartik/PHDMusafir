require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./config/db');

const app = express();
const PORT = process.env.PORT || 5000;

// Connect to MongoDB.
// NOTE: the admin account is no longer auto-created here with a hard-coded
// password. Create it once with `npm run seed:admin` (credentials come from
// ADMIN_EMAIL / ADMIN_PASSWORD in .env).
connectDB();

// Render / Netlify sit behind one reverse proxy — needed for correct client IPs in rate limiting
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

// ── Security headers ───────────────────────────────────────
app.use(helmet({
  // The API is called cross-origin by the client; images are served by Cloudinary
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// ── CORS: only the site's own origins ──────────────────────
// CLIENT_ORIGINS = comma-separated list, e.g. "https://phdmusafir.netlify.app,http://localhost:5173"
const allowedOrigins = (process.env.CLIENT_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // Same-origin / server-to-server requests have no Origin header
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(null, false); // no CORS headers → the browser blocks the response
  },
}));

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Health check route
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'The Traveler\'s Vellum API is running' });
});

// Routes
const authRoutes = require('./routes/authRoutes');
const storyRoutes = require('./routes/storyRoutes');
const userRoutes = require('./routes/userRoutes');
const journalRoutes = require('./routes/journalRoutes');
const blogRoutes = require('./routes/blogRoutes');
const adminRoutes = require('./routes/adminRoutes');
const commentRoutes = require('./routes/commentRoutes');
const coverRoutes = require('./routes/coverRoutes');
const siteImageRoutes = require('./routes/siteImageRoutes');
app.use('/api/auth', authRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api/users', userRoutes);
app.use('/api/journals', journalRoutes);
app.use('/api/blogs', blogRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/covers', coverRoutes);
app.use('/api/site-images', siteImageRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// Global error handler — maps known errors to 4xx and never echoes internal
// error text back to the client (it is logged on the server instead).
// Note: Cloudinary upload failures (from multer-storage-cloudinary) arrive as
// plain objects like { message, http_code } with no stack, so log the whole thing.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const detail = err?.message || err?.error?.message || (typeof err === 'string' ? err : 'Unknown error');
  console.error(`[${req.method} ${req.originalUrl}] error:`, err?.stack || err);

  // Body-parser: malformed JSON / body too large
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Malformed JSON in request body' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body is too large' });
  }
  // Mongoose: bad ObjectId / failed schema validation
  if (err?.name === 'CastError') {
    return res.status(400).json({ success: false, message: `Invalid ${err.path || 'value'}` });
  }
  if (err?.name === 'ValidationError' && err.errors) {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ success: false, message: messages.join(', ') });
  }
  // File too large / too many files, etc.
  if (err?.name === 'MulterError') {
    return res.status(400).json({ success: false, message: detail });
  }
  // Rejected file type from our upload fileFilter / content check
  if (/Only JPG, PNG, and WebP/.test(detail)) {
    return res.status(400).json({ success: false, message: detail });
  }
  // The browser sent a 0-byte image (e.g. an online-only OneDrive photo)
  if (detail === 'Empty file') {
    const msg = 'The selected image is empty (0 bytes). If it is stored in OneDrive or another cloud folder, open it once so it downloads, then select it again.';
    return res.status(400).json({ success: false, message: msg });
  }
  // Cloudinary rejected the upload (bad credentials, account limits, invalid params …)
  if (err && typeof err === 'object' && 'http_code' in err) {
    return res.status(502).json({ success: false, message: 'Image upload failed. Please try again later.' });
  }

  res.status(500).json({ success: false, message: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
