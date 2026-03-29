/* =============================================
   UPLOAD MIDDLEWARE — Multer Configuration
   ============================================= */

const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

// Ensure uploads directory exists
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Allowed file types
const ALLOWED_MIMETYPES = [
  // Documents
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  // Images
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  // Code / Archives
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'text/javascript',
  'text/html',
  'text/css',
  'application/x-python-code',
  'text/x-python',
  // Generic binary (for code files with unusual extensions)
  'application/octet-stream'
];

const ALLOWED_EXTENSIONS = [
  '.pdf', '.txt', '.md', '.csv',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg',
  '.zip',
  '.json', '.js', '.ts', '.jsx', '.tsx',
  '.py', '.rb', '.go', '.rs', '.java', '.c', '.cpp', '.h',
  '.html', '.css', '.scss',
  '.ipynb', '.sql', '.sh', '.yaml', '.yml', '.toml'
];

// Max file size: 10 MB
const MAX_FILE_SIZE = 10 * 1024 * 1024;

// Storage configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${uuidv4()}${ext}`;
    cb(null, uniqueName);
  }
});

// File filter
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();

  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return cb(new Error(`File extension '${ext}' is not allowed. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`), false);
  }

  // Accept the file (be lenient on mimetype since browsers are inconsistent)
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1
  }
});

module.exports = upload;
