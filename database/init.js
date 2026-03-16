/**
 * CDI IELTS - Database Init
 * Node.js 22+ da built-in sqlite (node:sqlite) ishlatadi
 * Node 18/20 da better-sqlite3 v11 ishlatadi
 */

const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'cdi_ielts.db');

let _DbClass = null;

function loadDbClass() {
  if (_DbClass) return _DbClass;

  // Option 1: Node 22.5+ built-in
  try {
    const { DatabaseSync } = require('node:sqlite');
    const test = new DatabaseSync(':memory:');
    test.exec('SELECT 1');
    test.close();

    class NodeBuiltinDB {
      constructor(filePath) {
        this._db = new DatabaseSync(filePath);
        this._db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
      }
      pragma(s) { try { this._db.exec('PRAGMA ' + s); } catch(e) {} }
      exec(sql) { this._db.exec(sql); }
      prepare(sql) {
        const s = this._db.prepare(sql);
        return {
          run: (...a) => s.run(...flatArgs(a)),
          get: (...a) => (s.get(...flatArgs(a)) || null),
          all: (...a) => (s.all(...flatArgs(a)) || [])
        };
      }
      close() { try { this._db.close(); } catch(e) {} }
    }
    _DbClass = NodeBuiltinDB;
    console.log('✅ SQLite: node:sqlite (built-in)');
    return _DbClass;
  } catch(e) { /* not available */ }

  // Option 2: better-sqlite3
  try {
    _DbClass = require('better-sqlite3');
    console.log('✅ SQLite: better-sqlite3');
    return _DbClass;
  } catch(e) { /* not installed */ }

  throw new Error(
    '\n❌ SQLite driver topilmadi!\n' +
    'Hal qilish usullari:\n' +
    '  • Node.js 22 ishlatish (node:sqlite built-in)\n' +
    '  • Yoki Node.js 20 LTS ishlatish + npm install\n' +
    '  • nvm install 20 && nvm use 20 && npm install\n'
  );
}

function flatArgs(args) {
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args;
}

function getDB(filePath) {
  const Cls = loadDbClass();
  const db = new Cls(filePath || DB_PATH);
  try { db.pragma('journal_mode = WAL'); } catch(e) {}
  try { db.pragma('foreign_keys = ON'); } catch(e) {}
  return db;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS exam_dates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    exam_time TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    max_students INTEGER DEFAULT 50,
    description TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    exam_id INTEGER NOT NULL,
    payment_check TEXT,
    payment_status TEXT DEFAULT 'pending',
    approved_by INTEGER,
    approved_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(exam_id) REFERENCES exam_dates(id),
    UNIQUE(user_id, exam_id)
  );
  CREATE TABLE IF NOT EXISTS tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL UNIQUE,
    listening_file TEXT,
    listening_audio TEXT,
    listening_duration INTEGER DEFAULT 40,
    reading_file TEXT,
    reading_duration INTEGER DEFAULT 60,
    writing_task1_image TEXT,
    writing_task1_topic TEXT,
    writing_task2_topic TEXT,
    writing_duration INTEGER DEFAULT 60,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(exam_id) REFERENCES exam_dates(id)
  );
  CREATE TABLE IF NOT EXISTS test_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    exam_id INTEGER NOT NULL,
    current_section TEXT DEFAULT 'listening',
    section_status TEXT DEFAULT 'active',
    listening_start TEXT,
    listening_end TEXT,
    reading_start TEXT,
    reading_end TEXT,
    writing_start TEXT,
    writing_end TEXT,
    break1_start TEXT,
    break1_end TEXT,
    break2_start TEXT,
    break2_end TEXT,
    status TEXT DEFAULT 'in_progress',
    started_at TEXT DEFAULT (datetime('now')),
    completed_at TEXT,
    UNIQUE(user_id, exam_id)
  );
  CREATE TABLE IF NOT EXISTS test_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    exam_id INTEGER NOT NULL,
    section TEXT NOT NULL,
    answer_data TEXT,
    file_path TEXT,
    submitted_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    exam_id INTEGER NOT NULL,
    session_id INTEGER,
    listening_score REAL,
    reading_score REAL,
    writing_score REAL,
    overall_score REAL,
    feedback TEXT,
    is_published INTEGER DEFAULT 0,
    published_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(exam_id) REFERENCES exam_dates(id)
  );
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    image TEXT,
    author_id INTEGER,
    is_published INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    exam_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    check_image TEXT,
    telegram_message_id INTEGER,
    status TEXT DEFAULT 'pending',
    admin_note TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(exam_id) REFERENCES exam_dates(id)
  );
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'admin',
    full_name TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info',
    is_read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_reg_user ON registrations(user_id);
  CREATE INDEX IF NOT EXISTS idx_reg_exam ON registrations(exam_id);
  CREATE INDEX IF NOT EXISTS idx_sess_user ON test_sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_res_user ON results(user_id);
  CREATE INDEX IF NOT EXISTS idx_pay_user ON payments(user_id);
  CREATE INDEX IF NOT EXISTS idx_pay_status ON payments(status);
`;

function initDB() {
  const db = getDB(DB_PATH);
  db.exec(SCHEMA);

  const ownerPass = bcrypt.hashSync('dragon1234', 12);
  const adminPass = bcrypt.hashSync('admin123', 12);

  db.prepare('INSERT OR IGNORE INTO admins (username,password,role,full_name) VALUES (?,?,?,?)')
    .run('ogabek', ownerPass, 'owner', 'Ogabek');
  db.prepare('INSERT OR IGNORE INTO admins (username,password,role,full_name) VALUES (?,?,?,?)')
    .run('admin', adminPass, 'admin', 'Administrator');

  console.log('✅ Database tayyor:', DB_PATH);
  console.log('👑 Owner: ogabek / dragon1234');
  console.log('🛡️  Admin: admin / admin123');

  try { db.close(); } catch(e) {}
  return DB_PATH;
}

module.exports = { initDB, DB_PATH, getDB };

if (require.main === module) {
  try { initDB(); } catch(e) { console.error(e.message); process.exit(1); }
}
