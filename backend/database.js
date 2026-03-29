/* =============================================
   DATABASE — sql.js Setup & Full Schema
   ============================================= */

const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'data', 'proofhire.db');

// Ensure data directory exists
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db = null;

// Save database to disk periodically
function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

// Auto-save every 5 seconds
setInterval(saveDatabase, 5000);

// Save on process exit
process.on('exit', saveDatabase);
process.on('SIGINT', () => { saveDatabase(); process.exit(); });
process.on('SIGTERM', () => { saveDatabase(); process.exit(); });

async function initDatabase() {
  const SQL = await initSqlJs();

  // Load existing database or create new
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log('  📦 Loaded existing database');
  } else {
    db = new SQL.Database();
    console.log('  📦 Created new database');
  }

  // Enable foreign keys
  db.run('PRAGMA foreign_keys = ON');

  // ========================
  // USERS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id                TEXT PRIMARY KEY,
      email             TEXT UNIQUE NOT NULL,
      password_hash     TEXT NOT NULL,
      role              TEXT NOT NULL CHECK (role IN ('seeker', 'provider', 'admin')),
      name              TEXT,
      company           TEXT,
      photo_url         TEXT,
      face_hash         TEXT UNIQUE,
      masked_username   TEXT UNIQUE,
      personal_data_json TEXT,
      status            TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'banned', 'rejected')),
      created_at        TEXT DEFAULT (datetime('now'))
    )
  `);

  // Seed admin account (always approved)
  const bcrypt = require('bcryptjs');
  const adminHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'admin123', 10);
  db.run(`
    INSERT OR IGNORE INTO users (id, email, password_hash, role, name, status, masked_username)
    VALUES ('admin-0000', 'admin@proofhire.local', ?, 'admin', 'Admin', 'approved', 'Admin#0000')
  `, [adminHash]);

  // ========================
  // PROOFS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS proofs (
      id                  TEXT PRIMARY KEY,
      user_id             TEXT NOT NULL,
      skill_tag           TEXT NOT NULL,
      file_url            TEXT,
      verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
      created_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // PROJECTS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS projects (
      id              TEXT PRIMARY KEY,
      client_id       TEXT NOT NULL,
      skill_required  TEXT NOT NULL,
      description     TEXT NOT NULL,
      status          TEXT DEFAULT 'open',
      created_at      TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // HIRES
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS hires (
      id          TEXT PRIMARY KEY,
      project_id  TEXT NOT NULL,
      worker_id   TEXT NOT NULL,
      status      TEXT DEFAULT 'pending',
      bill_url    TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (worker_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // CHATS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS chats (
      id          TEXT PRIMARY KEY,
      seeker_id   TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      message     TEXT NOT NULL,
      timestamp   TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (seeker_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (provider_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // PAYMENTS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS payments (
      id          TEXT PRIMARY KEY,
      hire_id     TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      seeker_id   TEXT NOT NULL,
      amount      REAL NOT NULL,
      status      TEXT DEFAULT 'pending',
      bill_url    TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (hire_id) REFERENCES hires(id) ON DELETE CASCADE,
      FOREIGN KEY (provider_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (seeker_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // CODING CHALLENGES
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS coding_challenges (
      id              TEXT PRIMARY KEY,
      seeker_id       TEXT NOT NULL,
      challenge_text  TEXT NOT NULL,
      test_cases      TEXT NOT NULL,
      solution_code   TEXT,
      passed          INTEGER DEFAULT 0,
      timestamp       TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (seeker_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // COMPLAINTS
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS complaints (
      id          TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      target_id   TEXT NOT NULL,
      description TEXT NOT NULL,
      status      TEXT DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
      timestamp   TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // ========================
  // ADMIN AUDIT LOG
  // ========================
  db.run(`
    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id          TEXT PRIMARY KEY,
      admin_id    TEXT NOT NULL,
      action      TEXT NOT NULL,
      target_type TEXT,
      target_id   TEXT,
      details     TEXT,
      timestamp   TEXT DEFAULT (datetime('now'))
    )
  `);

  // ========================
  // INDEXES
  // ========================
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_proofs_user_id ON proofs(user_id)',
    'CREATE INDEX IF NOT EXISTS idx_proofs_skill_tag ON proofs(skill_tag)',
    'CREATE INDEX IF NOT EXISTS idx_proofs_verification ON proofs(verification_status)',
    'CREATE INDEX IF NOT EXISTS idx_projects_skill ON projects(skill_required)',
    'CREATE INDEX IF NOT EXISTS idx_projects_client ON projects(client_id)',
    'CREATE INDEX IF NOT EXISTS idx_hires_project ON hires(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_hires_worker ON hires(worker_id)',
    'CREATE INDEX IF NOT EXISTS idx_chats_seeker ON chats(seeker_id)',
    'CREATE INDEX IF NOT EXISTS idx_chats_provider ON chats(provider_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_hire ON payments(hire_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_provider ON payments(provider_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_seeker ON payments(seeker_id)',
    'CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)',
    'CREATE INDEX IF NOT EXISTS idx_users_face_hash ON users(face_hash)',
    'CREATE INDEX IF NOT EXISTS idx_challenges_seeker ON coding_challenges(seeker_id)',
    'CREATE INDEX IF NOT EXISTS idx_complaints_reporter ON complaints(reporter_id)',
    'CREATE INDEX IF NOT EXISTS idx_complaints_target ON complaints(target_id)',
    'CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status)',
    'CREATE INDEX IF NOT EXISTS idx_audit_admin ON admin_audit_log(admin_id)'
  ];
  indexes.forEach(idx => db.run(idx));

  // Save initial schema
  saveDatabase();

  return db;
}

// Helper: run a query and return all rows as objects
function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

// Helper: run a query and return first row as object
function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

// Helper: run an INSERT/UPDATE/DELETE
function execute(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
  return { changes: db.getRowsModified() };
}

module.exports = {
  initDatabase,
  queryAll,
  queryOne,
  execute,
  getDb: () => db
};
