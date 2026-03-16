const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { getDB, withTransaction } = require('../database/db');
const { verifyOwnerToken } = require('../middleware/auth');

router.get('/dashboard', verifyOwnerToken, (req, res) => {
  try {
    const db = getDB();

    const totalUsers    = db.prepare("SELECT COUNT(*) as c FROM users").get().c;
    const totalExams    = db.prepare("SELECT COUNT(*) as c FROM exam_dates").get().c;
    const totalMocks    = db.prepare("SELECT COUNT(*) as c FROM test_sessions WHERE status='completed'").get().c;
    const totalRevenue  = db.prepare("SELECT COALESCE(SUM(amount),0) as t FROM payments WHERE status='approved'").get().t;
    const pendingPay    = db.prepare("SELECT COUNT(*) as c FROM payments WHERE status='pending'").get().c;
    const activeTests   = db.prepare("SELECT COUNT(*) as c FROM test_sessions WHERE status='in_progress'").get().c;

    const monthlyRevenue = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month,
             SUM(amount) as revenue, COUNT(*) as count
      FROM payments WHERE status='approved' AND created_at >= date('now','-12 months')
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month ASC
    `).all();

    const dailyRevenue = db.prepare(`
      SELECT date(created_at) as day,
             SUM(amount) as revenue, COUNT(*) as count
      FROM payments WHERE status='approved' AND created_at >= date('now','-30 days')
      GROUP BY date(created_at) ORDER BY day ASC
    `).all();

    const userGrowth = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, COUNT(*) as count
      FROM users WHERE created_at >= date('now','-6 months')
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month ASC
    `).all();

    const topExams = db.prepare(`
      SELECT e.title, e.exam_date,
             COUNT(p.id) as payment_count,
             COALESCE(SUM(p.amount),0) as total_revenue
      FROM exam_dates e
      LEFT JOIN payments p ON p.exam_id=e.id AND p.status='approved'
      GROUP BY e.id ORDER BY total_revenue DESC LIMIT 5
    `).all();

    const thisMonth = db.prepare(`
      SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as count
      FROM payments WHERE status='approved'
        AND strftime('%Y-%m', created_at) = strftime('%Y-%m','now')
    `).get();

    const lastMonth = db.prepare(`
      SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as count
      FROM payments WHERE status='approved'
        AND strftime('%Y-%m', created_at) = strftime('%Y-%m', date('now','-1 month'))
    `).get();

    res.json({
      stats: { totalUsers, totalExams, totalMocks, totalRevenue, pendingPayments: pendingPay, activeTests },
      monthlyRevenue, dailyRevenue, userGrowth, topExams, thisMonth, lastMonth
    });
  } catch(e) {
    console.error('owner dashboard:', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.get('/admins', verifyOwnerToken, (req, res) => {
  try {
    res.json(getDB().prepare(
      "SELECT id,username,role,full_name,is_active,created_at FROM admins ORDER BY created_at DESC"
    ).all());
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/admins', verifyOwnerToken, async (req, res) => {
  try {
    const { username, password, full_name, role } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username va parol kerak' });
    const db = getDB();
    const exists = db.prepare('SELECT id FROM admins WHERE username=?').get(username);
    if (exists) return res.status(400).json({ error: 'Bu username band' });
    const hashed = await bcrypt.hash(password, 12);
    const r = db.prepare('INSERT INTO admins (username,password,full_name,role) VALUES (?,?,?,?)')
      .run(username, hashed, full_name || username, role || 'admin');
    res.json({ success: true, id: r.lastInsertRowid });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/admins/:id/toggle', verifyOwnerToken, (req, res) => {
  try {
    const db = getDB();
    const adm = db.prepare('SELECT role FROM admins WHERE id=?').get(req.params.id);
    if (adm?.role === 'owner') return res.status(403).json({ error: 'Owner bloklanmaydi' });
    db.prepare('UPDATE admins SET is_active=CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=?').run(req.params.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/admins/:id/password', verifyOwnerToken, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || password.length < 6) return res.status(400).json({ error: 'Kamida 6 ta belgi' });
    const hashed = await bcrypt.hash(password, 12);
    getDB().prepare('UPDATE admins SET password=? WHERE id=?').run(hashed, req.params.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/change-password', verifyOwnerToken, async (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    const db = getDB();
    const owner = db.prepare('SELECT password FROM admins WHERE id=?').get(req.admin.id);
    const valid = await bcrypt.compare(old_password, owner.password);
    if (!valid) return res.status(400).json({ error: 'Eski parol noto\'g\'ri' });
    const hashed = await bcrypt.hash(new_password, 12);
    db.prepare('UPDATE admins SET password=? WHERE id=?').run(hashed, req.admin.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.get('/all-payments', verifyOwnerToken, (req, res) => {
  try {
    res.json(getDB().prepare(`
      SELECT p.*, u.full_name, u.phone, e.title as exam_title, e.exam_date
      FROM payments p JOIN users u ON p.user_id=u.id JOIN exam_dates e ON p.exam_id=e.id
      ORDER BY p.created_at DESC
    `).all());
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.get('/all-results', verifyOwnerToken, (req, res) => {
  try {
    res.json(getDB().prepare(`
      SELECT r.*, u.full_name, u.phone, e.title as exam_title, e.exam_date
      FROM results r JOIN users u ON r.user_id=u.id JOIN exam_dates e ON r.exam_id=e.id
      ORDER BY r.created_at DESC
    `).all());
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.get('/system-info', verifyOwnerToken, (req, res) => {
  try {
    const { DB_PATH } = require('../database/db');
    let dbSize = 'N/A';
    try {
      const s = require('fs').statSync(DB_PATH || require('../database/init').DB_PATH);
      dbSize = (s.size / 1024 / 1024).toFixed(2) + ' MB';
    } catch(e) {}
    res.json({
      node_version: process.version,
      platform: process.platform,
      uptime_minutes: Math.floor(process.uptime() / 60),
      memory_mb: (process.memoryUsage().rss / 1024 / 1024).toFixed(1) + ' MB',
      db_size: dbSize,
      env: process.env.NODE_ENV || 'development'
    });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
