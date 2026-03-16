const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDB, withTransaction } = require('../database/db');
const { verifyUserToken } = require('../middleware/auth');
const { sendPaymentNotification } = require('../config/telegram');

const payStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../public/uploads/payments');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `pay_${Date.now()}_${Math.random().toString(36).substr(2,6)}${ext}`);
  }
});
const upload = multer({
  storage: payStorage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/image\/(jpeg|jpg|png|gif|webp)/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Faqat rasm fayl yuklash mumkin'));
  }
});

// ---- Profile ----
router.get('/profile', verifyUserToken, (req, res) => {
  try {
    const u = getDB().prepare('SELECT id,full_name,phone,email,created_at FROM users WHERE id=?').get(req.user.id);
    res.json(u);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/profile', verifyUserToken, async (req, res) => {
  try {
    const { full_name, email } = req.body;
    const db = getDB();
    if (email) {
      const clash = db.prepare('SELECT id FROM users WHERE email=? AND id!=?').get(email, req.user.id);
      if (clash) return res.status(400).json({ error: 'Bu email boshqa foydalanuvchiga tegishli' });
    }
    db.prepare(`UPDATE users SET full_name=?,email=?,updated_at=datetime('now') WHERE id=?`)
      .run(full_name || req.user.full_name, email || req.user.email, req.user.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/change-password', verifyUserToken, async (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) return res.status(400).json({ error: 'Eski va yangi parol kerak' });
    if (new_password.length < 6) return res.status(400).json({ error: 'Yangi parol kamida 6 ta belgi' });
    const db = getDB();
    const user = db.prepare('SELECT password FROM users WHERE id=?').get(req.user.id);
    const valid = await bcrypt.compare(old_password, user.password);
    if (!valid) return res.status(400).json({ error: 'Eski parol noto\'g\'ri' });
    const hashed = await bcrypt.hash(new_password, 12);
    db.prepare('UPDATE users SET password=? WHERE id=?').run(hashed, req.user.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- Exam Dates ----
router.get('/exam-dates', verifyUserToken, (req, res) => {
  try {
    const db = getDB();
    const exams = db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM registrations r WHERE r.exam_id=e.id AND r.payment_status='approved') as enrolled_count,
        (SELECT id   FROM registrations r WHERE r.exam_id=e.id AND r.user_id=?) as user_reg_id,
        (SELECT payment_status FROM registrations r WHERE r.exam_id=e.id AND r.user_id=?) as user_payment_status
      FROM exam_dates e
      WHERE e.is_active=1 AND datetime(e.exam_date||' '||e.exam_time) >= datetime('now','-2 hours')
      ORDER BY e.exam_date ASC, e.exam_time ASC
    `).all(req.user.id, req.user.id);
    res.json(exams);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- Register for Exam ----
router.post('/register-exam', verifyUserToken, upload.single('payment_check'), async (req, res) => {
  try {
    const { exam_id } = req.body;
    if (!exam_id) return res.status(400).json({ error: 'Imtihon ID kerak' });
    const db = getDB();

    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=? AND is_active=1').get(exam_id);
    if (!exam) return res.status(404).json({ error: 'Imtihon topilmadi' });

    const existing = db.prepare('SELECT id FROM registrations WHERE user_id=? AND exam_id=?').get(req.user.id, exam_id);
    if (existing) return res.status(400).json({ error: 'Siz bu imtihonga allaqachon ro\'yxatdan o\'tgansiz' });

    // Weekly limit: max 3 per week
    const weekStart = getWeekStart();
    const weekEnd   = getWeekEnd();
    const { cnt } = db.prepare(`
      SELECT COUNT(*) as cnt FROM registrations r
      JOIN exam_dates e ON r.exam_id=e.id
      WHERE r.user_id=? AND r.payment_status='approved'
        AND e.exam_date>=? AND e.exam_date<?
    `).get(req.user.id, weekStart, weekEnd);

    if (cnt >= 3) {
      return res.status(400).json({
        error: `Siz bu haftada 3 ta mock topshirdingiz (${weekStart} – ${weekEnd}). Keyingi haftani kuting.`
      });
    }

    const checkPath = req.file ? `/uploads/payments/${req.file.filename}` : null;

    let regId, payId;
    withTransaction(() => {
      const regR = db.prepare(
        `INSERT INTO registrations (user_id,exam_id,payment_check,payment_status) VALUES (?,?,?,'pending')`
      ).run(req.user.id, exam_id, checkPath);
      regId = regR.lastInsertRowid;

      const payR = db.prepare(
        `INSERT INTO payments (user_id,exam_id,amount,check_image,status) VALUES (?,?,?,?,'pending')`
      ).run(req.user.id, exam_id, exam.price, checkPath);
      payId = payR.lastInsertRowid;
    });

    // Telegram notification (async, don't block response)
    const checkFullPath = req.file
      ? path.join(__dirname, '../public/uploads/payments', req.file.filename)
      : null;

    sendPaymentNotification(req.user, exam, payId, checkFullPath)
      .then(tgMsgId => {
        if (tgMsgId) {
          getDB().prepare('UPDATE payments SET telegram_message_id=? WHERE id=?').run(tgMsgId, payId);
        }
      })
      .catch(e => console.warn('Telegram notification failed:', e.message));

    res.json({ success: true, message: 'Ro\'yxatdan o\'tdingiz! Admin tasdiqlashini kuting.' });
  } catch(e) {
    console.error('register-exam:', e.message);
    res.status(500).json({ error: 'Xato: ' + e.message });
  }
});

// ---- My Registrations ----
router.get('/my-registrations', verifyUserToken, (req, res) => {
  try {
    const regs = getDB().prepare(`
      SELECT r.*, e.title, e.exam_date, e.exam_time, e.price,
        ts.status as session_status, ts.current_section
      FROM registrations r
      JOIN exam_dates e ON r.exam_id=e.id
      LEFT JOIN test_sessions ts ON ts.user_id=r.user_id AND ts.exam_id=r.exam_id
      WHERE r.user_id=? ORDER BY e.exam_date DESC
    `).all(req.user.id);
    res.json(regs);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- My Results ----
router.get('/my-results', verifyUserToken, (req, res) => {
  try {
    const results = getDB().prepare(`
      SELECT r.*, e.title as exam_title, e.exam_date
      FROM results r JOIN exam_dates e ON r.exam_id=e.id
      WHERE r.user_id=? AND r.is_published=1
      ORDER BY r.created_at DESC
    `).all(req.user.id);
    res.json(results);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- Posts ----
router.get('/posts', verifyUserToken, (req, res) => {
  try {
    res.json(getDB().prepare('SELECT * FROM posts WHERE is_published=1 ORDER BY created_at DESC LIMIT 30').all());
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- Notifications ----
router.get('/notifications', verifyUserToken, (req, res) => {
  try {
    res.json(getDB().prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50').all(req.user.id));
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/notifications/read', verifyUserToken, (req, res) => {
  try {
    getDB().prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ---- Test Status ----
router.get('/test-status/:examId', verifyUserToken, (req, res) => {
  try {
    const db = getDB();
    const examId = parseInt(req.params.examId);
    const now = new Date();

    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=?').get(examId);
    if (!exam) return res.status(404).json({ error: 'Imtihon topilmadi' });

    const reg = db.prepare(
      `SELECT * FROM registrations WHERE user_id=? AND exam_id=? AND payment_status='approved'`
    ).get(req.user.id, examId);
    if (!reg) return res.status(403).json({ error: 'Siz bu imtihon uchun ruxsatga ega emassiz. Avval to\'lovni tasdiqlating.' });

    const examDT = new Date(`${exam.exam_date}T${exam.exam_time}`);
    const diffMs = examDT - now;

    let session = db.prepare('SELECT * FROM test_sessions WHERE user_id=? AND exam_id=?').get(req.user.id, examId);

    if (diffMs > 0) {
      return res.json({
        status: 'waiting',
        message: 'Test boshlanishini kuting',
        starts_at: examDT.toISOString(),
        seconds_left: Math.ceil(diffMs / 1000)
      });
    }

    // Time has come — create session if not exists
    if (!session) {
      withTransaction(() => {
        db.prepare(`
          INSERT OR IGNORE INTO test_sessions
            (user_id, exam_id, current_section, section_status, status, started_at, listening_start)
          VALUES (?,?,'listening','active','in_progress',datetime('now'),datetime('now'))
        `).run(req.user.id, examId);
      });
      session = db.prepare('SELECT * FROM test_sessions WHERE user_id=? AND exam_id=?').get(req.user.id, examId);
    }

    const test = db.prepare('SELECT * FROM tests WHERE exam_id=?').get(examId);

    res.json({
      status: session.status === 'completed' ? 'completed' : 'active',
      session,
      test: test ? {
        id: test.id,
        listening_file: test.listening_file,
        listening_audio: test.listening_audio,
        listening_duration: test.listening_duration,
        reading_file: test.reading_file,
        reading_duration: test.reading_duration,
        writing_task1_image: test.writing_task1_image,
        writing_task1_topic: test.writing_task1_topic,
        writing_task2_topic: test.writing_task2_topic,
        writing_duration: test.writing_duration
      } : null
    });
  } catch(e) {
    console.error('test-status:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---- Submit Section ----
router.post('/submit-section', verifyUserToken, upload.single('file'), (req, res) => {
  try {
    const { exam_id, section, answer_data, action } = req.body;
    const db = getDB();

    const session = db.prepare('SELECT * FROM test_sessions WHERE user_id=? AND exam_id=?')
      .get(req.user.id, exam_id);
    if (!session) return res.status(404).json({ error: 'Test sessiyasi topilmadi' });
    if (session.status === 'completed') return res.json({ success: true, next_section: 'completed' });

    const filePath = req.file ? `/uploads/submissions/${req.file.filename}` : null;

    withTransaction(() => {
      // Save answer
      if (answer_data || filePath) {
        db.prepare(`
          INSERT INTO test_answers (session_id,user_id,exam_id,section,answer_data,file_path)
          VALUES (?,?,?,?,?,?)
        `).run(session.id, req.user.id, exam_id, section || action?.replace('complete_','') || 'unknown', answer_data || null, filePath);
      }

      const actionMap = {
        complete_listening: `UPDATE test_sessions SET listening_end=datetime('now'), current_section='break1', section_status='break', break1_start=datetime('now') WHERE id=?`,
        start_reading:      `UPDATE test_sessions SET break1_end=datetime('now'), current_section='reading', section_status='active', reading_start=datetime('now') WHERE id=?`,
        complete_reading:   `UPDATE test_sessions SET reading_end=datetime('now'), current_section='break2', section_status='break', break2_start=datetime('now') WHERE id=?`,
        start_writing:      `UPDATE test_sessions SET break2_end=datetime('now'), current_section='writing', section_status='active', writing_start=datetime('now') WHERE id=?`,
        complete_writing:   `UPDATE test_sessions SET writing_end=datetime('now'), current_section='completed', status='completed', completed_at=datetime('now') WHERE id=?`
      };

      if (actionMap[action]) {
        db.prepare(actionMap[action]).run(session.id);
      }
    });

    const responseMap = {
      complete_listening: { next_section: 'break1', break_duration: 300, message: '5 daqiqa tanaffus. Keyin Reading boshlaydi.' },
      start_reading:      { next_section: 'reading' },
      complete_reading:   { next_section: 'break2', break_duration: 300, message: '5 daqiqa tanaffus. Keyin Writing boshlaydi.' },
      start_writing:      { next_section: 'writing' },
      complete_writing:   { next_section: 'completed', message: 'Imtihon yakunlandi! Tabriklaymiz!' }
    };

    res.json({ success: true, ...(responseMap[action] || {}) });
  } catch(e) {
    console.error('submit-section:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// helpers
function getWeekStart() {
  const d = new Date();
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  return d.toISOString().split('T')[0];
}
function getWeekEnd() {
  const d = new Date(getWeekStart());
  d.setDate(d.getDate() + 7);
  return d.toISOString().split('T')[0];
}

module.exports = router;
