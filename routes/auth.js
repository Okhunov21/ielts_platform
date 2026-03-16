const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { getDB }         = require('../database/db');
const { generateToken } = require('../middleware/auth');

// Login rate limit: 20 attempts per 15 min per IP
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: '15 daqiqa ichida juda ko\'p urinish. Kuting.' },
  // Don't count successful requests
  skipSuccessfulRequests: true
});

// ── USER REGISTER ─────────────────────────────────────────────
router.post('/user/register', async (req, res) => {
  try {
    const { full_name, phone, email, password } = req.body;
    if (!full_name || !phone || !password) {
      return res.status(400).json({ error: 'Ism, telefon va parol kiritish shart' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Parol kamida 6 ta belgidan iborat bo\'lsin' });
    }

    const phoneClean = String(phone).replace(/\s+/g, '');
    const db = getDB();

    const exists = db.prepare('SELECT id FROM users WHERE phone=?').get(phoneClean);
    if (exists) return res.status(400).json({ error: 'Bu telefon raqam allaqachon ro\'yxatdan o\'tgan' });

    if (email && email.trim()) {
      const emailExists = db.prepare('SELECT id FROM users WHERE email=?').get(email.trim());
      if (emailExists) return res.status(400).json({ error: 'Bu email allaqachon ishlatilgan' });
    }

    const hashed = await bcrypt.hash(password, 12);
    const result = db.prepare(
      `INSERT INTO users (full_name, phone, email, password, role) VALUES (?,?,?,?,'user')`
    ).run(full_name.trim(), phoneClean, email?.trim() || null, hashed);

    const token = generateToken({ id: result.lastInsertRowid, role: 'user' });
    res.json({ success: true, token });
  } catch(e) {
    console.error('[register]', e.message);
    res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
});

// ── USER LOGIN ────────────────────────────────────────────────
router.post('/user/login', loginLimit, async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) {
      return res.status(400).json({ error: 'Telefon va parol kerak' });
    }

    const db   = getDB();
    const user = db.prepare('SELECT * FROM users WHERE phone=?').get(String(phone).replace(/\s+/g,''));

    if (!user)         return res.status(401).json({ error: 'Telefon yoki parol noto\'g\'ri' });
    if (!user.is_active) return res.status(403).json({ error: 'Akkaunt bloklangan. Admin bilan bog\'laning.' });

    const valid = await bcrypt.compare(String(password), user.password);
    if (!valid) return res.status(401).json({ error: 'Telefon yoki parol noto\'g\'ri' });

    const token = generateToken({ id: user.id, role: 'user' });
    res.json({
      success: true,
      token,
      user: { id: user.id, full_name: user.full_name, phone: user.phone, email: user.email }
    });
  } catch(e) {
    console.error('[user/login]', e.message);
    res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
});

// ── ADMIN LOGIN ───────────────────────────────────────────────
router.post('/admin/login', loginLimit, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Login va parol kerak' });
    }

    const db    = getDB();
    const admin = db.prepare('SELECT * FROM admins WHERE username=? AND is_active=1').get(String(username).trim());

    if (!admin) return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri' });

    const valid = await bcrypt.compare(String(password), admin.password);
    if (!valid) return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri' });

    // Admin can be either 'admin' or 'owner' role — both allowed
    const token = generateToken({ id: admin.id, role: admin.role });
    res.json({
      success: true,
      token,
      admin: { id: admin.id, username: admin.username, role: admin.role, full_name: admin.full_name }
    });
  } catch(e) {
    console.error('[admin/login]', e.message);
    res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
});

// ── OWNER LOGIN ───────────────────────────────────────────────
router.post('/owner/login', loginLimit, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Login va parol kerak' });
    }

    const db    = getDB();
    const admin = db.prepare(`SELECT * FROM admins WHERE username=? AND role='owner' AND is_active=1`)
                    .get(String(username).trim());

    if (!admin) return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri' });

    const valid = await bcrypt.compare(String(password), admin.password);
    if (!valid) return res.status(401).json({ error: 'Login yoki parol noto\'g\'ri' });

    const token = generateToken({ id: admin.id, role: 'owner' });
    res.json({
      success: true,
      token,
      admin: { id: admin.id, username: admin.username, role: 'owner', full_name: admin.full_name }
    });
  } catch(e) {
    console.error('[owner/login]', e.message);
    res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
});

// ── TEST endpoint (check if server is alive) ──────────────────
router.get('/ping', (req, res) => res.json({ ok: true }));

module.exports = router;
