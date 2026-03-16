const jwt = require('jsonwebtoken');
const { getDB } = require('../database/db');

const JWT_SECRET = process.env.JWT_SECRET || 'cdi_ielts_super_secret_2024_change_in_prod';

function generateToken(payload, expiresIn = '7d') {
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return null;
}

function verifyUserToken(req, res, next) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: 'Avtorizatsiya kerak (token yo\'q)' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'user') {
      return res.status(403).json({ error: 'Bu endpoint faqat foydalanuvchilar uchun' });
    }
    const db   = getDB();
    const user = db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(decoded.id);
    if (!user) return res.status(401).json({ error: 'Foydalanuvchi topilmadi yoki bloklangan' });
    req.user = user;
    next();
  } catch(e) {
    if (e.name === 'TokenExpiredError') return res.status(401).json({ error: 'Token muddati o\'tgan. Qayta login qiling.' });
    if (e.name === 'JsonWebTokenError')  return res.status(401).json({ error: 'Token yaroqsiz' });
    return res.status(401).json({ error: 'Token xatosi: ' + e.message });
  }
}

function verifyAdminToken(req, res, next) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: 'Avtorizatsiya kerak (token yo\'q)' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!['admin', 'owner'].includes(decoded.role)) {
      return res.status(403).json({ error: 'Bu endpoint faqat adminlar uchun' });
    }
    const db    = getDB();
    const admin = db.prepare('SELECT * FROM admins WHERE id=? AND is_active=1').get(decoded.id);
    if (!admin) return res.status(401).json({ error: 'Admin topilmadi yoki bloklangan' });
    req.admin = admin;
    next();
  } catch(e) {
    if (e.name === 'TokenExpiredError') return res.status(401).json({ error: 'Token muddati o\'tgan. Qayta login qiling.' });
    if (e.name === 'JsonWebTokenError')  return res.status(401).json({ error: 'Token yaroqsiz' });
    return res.status(401).json({ error: 'Token xatosi: ' + e.message });
  }
}

function verifyOwnerToken(req, res, next) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: 'Avtorizatsiya kerak (token yo\'q)' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'owner') {
      return res.status(403).json({ error: 'Bu endpoint faqat owner uchun' });
    }
    const db    = getDB();
    const admin = db.prepare(`SELECT * FROM admins WHERE id=? AND role='owner' AND is_active=1`).get(decoded.id);
    if (!admin) return res.status(401).json({ error: 'Owner topilmadi' });
    req.admin = admin;
    next();
  } catch(e) {
    if (e.name === 'TokenExpiredError') return res.status(401).json({ error: 'Token muddati o\'tgan. Qayta login qiling.' });
    if (e.name === 'JsonWebTokenError')  return res.status(401).json({ error: 'Token yaroqsiz' });
    return res.status(401).json({ error: 'Token xatosi: ' + e.message });
  }
}

module.exports = { generateToken, verifyUserToken, verifyAdminToken, verifyOwnerToken, JWT_SECRET };
