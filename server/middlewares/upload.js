const multer = require('multer');
const { Readable } = require('stream');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('../config/cloudinary');

/* ── Content check ───────────────────────────────────────────
   The browser-supplied MIME type can be anything, so before a file is
   handed to Cloudinary we read it (≤10 MB, enforced by multer) and check
   its first bytes really are a JPEG, PNG or WebP image. */
const looksLikeImage = (b) =>
  (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||                      // JPEG
  (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) || // PNG
  (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP');          // WebP

class VerifiedImageStorage {
  constructor(inner) { this.inner = inner; }

  _handleFile(req, file, cb) {
    const chunks = [];
    file.stream.on('data', (c) => chunks.push(c));
    file.stream.on('error', cb);
    file.stream.on('end', () => {
      const buf = Buffer.concat(chunks);
      if (buf.length === 0) return cb(new Error('Empty file'));
      if (!looksLikeImage(buf)) return cb(new Error('Only JPG, PNG, and WebP images are allowed (file content is not a valid image)'));
      // multer's file object is read-only, so hand the inner storage a copy with a fresh stream
      this.inner._handleFile(req, { ...file, stream: Readable.from(buf) }, cb);
    });
  }

  _removeFile(req, file, cb) { this.inner._removeFile(req, file, cb); }
}

// ── Stories storage (original — unchanged) ──────────────────
const storage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: 'phdmusafir/stories',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [
      {
        width: 1200,
        height: 800,
        crop: 'limit',
        quality: 'auto',
        fetch_format: 'auto',
      },
    ],
  },
});

// ── Blog storage (separate folder, same transforms) ─────────
const blogStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: 'phdmusafir/blogs',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [
      {
        width: 1920,
        height: 1080,
        crop: 'limit',
        quality: 'auto',
        fetch_format: 'auto',
      },
    ],
  },
});

// ── Category cover storage (admin-managed Journal covers) ───
const coverStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: 'phdmusafir/covers',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [
      {
        width: 2400,
        height: 1600,
        crop: 'limit',
        quality: 'auto',
        fetch_format: 'auto',
      },
    ],
  },
});

// Shared file filter — only allow image MIME types
const fileFilter = (req, file, cb) => {
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and WebP images are allowed'), false);
  }
};

// Original single-image uploader (stories)
const upload = multer({
  storage: new VerifiedImageStorage(storage),
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB per file
});

// Blog multi-image uploader — same rules, capped at 10 files
const uploadBlog = multer({
  storage: new VerifiedImageStorage(blogStorage),
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB per file
});

// Category cover uploader — single image
const uploadCover = multer({
  storage: new VerifiedImageStorage(coverStorage),
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB per file
});

module.exports = upload;
module.exports.uploadBlog = uploadBlog;
module.exports.uploadCover = uploadCover;
