// TEST ONLY. Preloaded with `node -r` to replace Cloudinary with an offline test double.
// Uploads are drained to memory and given a URL that points at an image the
// client already serves; destroy() calls are logged for cleanup assertions.
const Module = require('module');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const LOG = process.env.CLOUDINARY_LOG || path.join(__dirname, '../.cloudinary-calls.log');
// Uploaded files are 'served' from an image the client already ships
const IMAGE_URL = process.env.MOCK_IMAGE_URL || 'http://127.0.0.1:5173/hero-bg.jpg';

class MockStorage {
  constructor(opts) { this.folder = (opts.params && opts.params.folder) || 'mock'; }
  _handleFile(req, file, cb) {
    let size = 0;
    file.stream.on('data', (c) => { size += c.length; });
    file.stream.on('end', () => {
      if (size === 0) return cb(new Error('Empty file'));
      const id = crypto.randomBytes(6).toString('hex');
      const publicId = `${this.folder}/${id}`;
      fs.appendFileSync(LOG, `upload ${publicId} ${size}\n`);
      cb(null, { path: `${IMAGE_URL}?mock=${publicId}`, filename: publicId, size });
    });
    file.stream.on('error', cb);
  }
  _removeFile(req, file, cb) { cb(null); }
}

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const mod = origLoad.apply(this, arguments);
  if (request === 'multer-storage-cloudinary') return { CloudinaryStorage: MockStorage };
  if (request === 'cloudinary' && !mod.__mocked) {
    mod.v2.uploader.destroy = async (id) => { fs.appendFileSync(LOG, `destroy ${id}\n`); return { result: 'ok' }; };
    mod.__mocked = true;
  }
  return mod;
};
