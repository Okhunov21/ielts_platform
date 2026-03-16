require('dotenv').config();
const express = require('express');
const path    = require('path');
const fs      = require('fs');
const helmet  = require('helmet');
const cors    = require('cors');
const rateLimit = require('express-rate-limit');

const { initDB }            = require('./database/init');
const { getDB, withTransaction } = require('./database/db');
const { setupBotCommands }  = require('./config/telegram');

// ── 1. Init DB ────────────────────────────────────────────────
try { initDB(); }
catch(e) { console.error('DB init failed:', e.message); process.exit(1); }

const app  = express();
const PORT = process.env.PORT || 3000;

// ── 2. Trust proxy (Nginx / Railway / Render) ─────────────────
app.set('trust proxy', 1);

// ── 3. Security headers ───────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

// ── 4. CORS ───────────────────────────────────────────────────
app.use(cors({
  origin: true,
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));
app.options('*', cors());

// ── 5. Body parsers ───────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── 6. Rate limiting ──────────────────────────────────────────
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/uploads'),
  message: { error: 'Juda ko\'p so\'rov. Bir daqiqa kuting.' }
});
app.use('/api/', apiLimiter);

// ── 7. Upload dirs ────────────────────────────────────────────
['payments','audio','listening','reading','images','submissions','misc'].forEach(d =>
  fs.mkdirSync(path.join(__dirname, 'public/uploads', d), { recursive: true })
);

// ── 8. Static files ───────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', etag: true }));
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));

// ── 9. Health check ───────────────────────────────────────────
app.get('/health', (req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

// ── 10. API Routes ────────────────────────────────────────────
app.use('/api/auth',  require('./routes/auth'));
app.use('/api/user',  require('./routes/user'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/owner', require('./routes/owner'));

// ── 11. API 404 handler (before SPA fallback) ─────────────────
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `API endpoint topilmadi: ${req.method} ${req.path}` });
});

// ── 12. SPA fallback — ALL non-API routes → index.html ────────
//   /          → index.html  (user panel)
//   /admin     → index.html  (admin panel — JS handles it)
//   /owner     → index.html  (owner panel — JS handles it)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── 13. Global error handler ──────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: 'Server xatosi: ' + err.message });
  } else {
    res.status(500).send('Server xatosi');
  }
});

// ── 14. Telegram bot ──────────────────────────────────────────
async function approvePaymentBot(paymentId, chatId) {
  try {
    const db = getDB();
    const pay  = db.prepare('SELECT * FROM payments WHERE id=?').get(paymentId);
    if (!pay || pay.status !== 'pending') return;
    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=?').get(pay.exam_id);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(pay.user_id);
    withTransaction(() => {
      db.prepare(`UPDATE payments SET status='approved',updated_at=datetime('now') WHERE id=?`).run(paymentId);
      db.prepare(`UPDATE registrations SET payment_status='approved',approved_at=datetime('now') WHERE user_id=? AND exam_id=?`).run(pay.user_id, pay.exam_id);
      db.prepare(`INSERT INTO notifications(user_id,title,message,type) VALUES(?,?,?,?)`).run(
        pay.user_id, "To'lovingiz tasdiqlandi! ✅",
        `${exam.title} uchun to'lovingiz tasdiqlandi. ${exam.exam_date} kuni soat ${exam.exam_time}da test boshlanadi.`,
        'success'
      );
    });
    const { getBot } = require('./config/telegram');
    const bot = getBot();
    if (bot && chatId) await bot.sendMessage(chatId,
      `✅ #${paymentId} TASDIQLANDI\n👤 ${user.full_name}\n📝 ${exam.title}\n💰 ${pay.amount.toLocaleString()} UZS`);
  } catch(e) { console.error('approveBot:', e.message); }
}

async function rejectPaymentBot(paymentId, chatId) {
  try {
    const db = getDB();
    const pay  = db.prepare('SELECT * FROM payments WHERE id=?').get(paymentId);
    if (!pay || pay.status !== 'pending') return;
    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=?').get(pay.exam_id);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(pay.user_id);
    withTransaction(() => {
      db.prepare(`UPDATE payments SET status='rejected',updated_at=datetime('now') WHERE id=?`).run(paymentId);
      db.prepare(`UPDATE registrations SET payment_status='rejected' WHERE user_id=? AND exam_id=?`).run(pay.user_id, pay.exam_id);
      db.prepare(`INSERT INTO notifications(user_id,title,message,type) VALUES(?,?,?,?)`).run(
        pay.user_id, "To'lovingiz rad etildi ❌",
        `${exam.title} uchun to'lovingiz rad etildi. Qayta urinib ko'ring.`, 'error'
      );
    });
    const { getBot } = require('./config/telegram');
    const bot = getBot();
    if (bot && chatId) await bot.sendMessage(chatId,
      `❌ #${paymentId} RAD ETILDI\n👤 ${user.full_name}\n📝 ${exam.title}`);
  } catch(e) { console.error('rejectBot:', e.message); }
}

setupBotCommands(approvePaymentBot, rejectPaymentBot).catch(e =>
  console.warn('Telegram setup warning:', e.message)
);

// ── 15. Start server ──────────────────────────────────────────
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅ CDI IELTS Platform ishga tushdi`);
  console.log(`   http://localhost:${PORT}`);
  console.log(`   Admin:  http://localhost:${PORT}/admin`);
  console.log(`   Owner:  http://localhost:${PORT}/owner`);
  console.log(`\n   Owner login: ogabek / dragon1234`);
  console.log(`   Admin login: admin / admin123\n`);
});

server.keepAliveTimeout = 65000;
server.headersTimeout   = 66000;

// ── 16. Graceful shutdown ─────────────────────────────────────
process.on('SIGTERM', () => { server.close(() => process.exit(0)); });
process.on('SIGINT',  () => { server.close(() => process.exit(0)); });
process.on('uncaughtException',  e => console.error('[uncaughtException]',  e.message));
process.on('unhandledRejection', e => console.error('[unhandledRejection]', e));

module.exports = app;
