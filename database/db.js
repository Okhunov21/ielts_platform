/**
 * CDI IELTS - Database Manager
 * 
 * Muammolar va yechimlar:
 * 1. SQLite "database is locked" — WAL mode + busy_timeout
 * 2. Concurrent reads — connection pooling (har request uchun yangi connection)
 * 3. Transactions — atomic operations
 */

const path = require('path');
const { getDB: createDB, DB_PATH, initDB } = require('./init');

// Ensure DB exists
let _initialized = false;
function ensureInit() {
  if (!_initialized) {
    try { initDB(); } catch(e) { /* already exists */ }
    _initialized = true;
  }
}

// For SQLite we use a SINGLE shared connection with WAL mode
// WAL allows multiple readers + 1 writer simultaneously
let _sharedDB = null;

function getDB() {
  ensureInit();
  
  if (!_sharedDB || isDBClosed(_sharedDB)) {
    _sharedDB = createDB(DB_PATH);
    
    // CRITICAL: These settings prevent "database is locked" errors
    try {
      // WAL mode = multiple readers, non-blocking writes
      _sharedDB.exec("PRAGMA journal_mode=WAL;");
      // Wait up to 10 seconds if DB is locked, retry instead of failing
      _sharedDB.exec("PRAGMA busy_timeout=10000;");
      // Sync mode: NORMAL is safe enough and much faster than FULL
      _sharedDB.exec("PRAGMA synchronous=NORMAL;");
      // Cache size: 64MB — reduces disk I/O under load
      _sharedDB.exec("PRAGMA cache_size=-65536;");
      // Foreign keys
      _sharedDB.exec("PRAGMA foreign_keys=ON;");
      // Temp store in memory
      _sharedDB.exec("PRAGMA temp_store=MEMORY;");
      // WAL autocheckpoint: checkpoint every 1000 pages
      _sharedDB.exec("PRAGMA wal_autocheckpoint=1000;");
    } catch(e) {
      console.warn('DB pragma warning:', e.message);
    }
  }
  
  return _sharedDB;
}

function isDBClosed(db) {
  try {
    db.prepare('SELECT 1').get();
    return false;
  } catch(e) {
    return true;
  }
}

/**
 * Run multiple operations in a transaction (atomic)
 * If any step fails, ALL steps are rolled back
 */
function withTransaction(fn) {
  const db = getDB();
  
  // better-sqlite3 style transaction
  if (typeof db.transaction === 'function') {
    const txn = db.transaction(fn);
    return txn();
  }
  
  // Manual transaction for node:sqlite wrapper
  db.exec('BEGIN');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch(e) {
    try { db.exec('ROLLBACK'); } catch(_) {}
    throw e;
  }
}

module.exports = { getDB, withTransaction, DB_PATH };
