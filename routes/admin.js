const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDB, withTransaction } = require('../database/db');
const { verifyAdminToken } = require('../middleware/auth');

// ---- Multer for test files ----
const testStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dirs = {
      audio: '../public/uploads/audio',
      listening_file: '../public/uploads/listening',
      reading_file: '../public/uploads/reading',
      task1_image: '../public/uploads/images'
    };
    const dir = path.join(__dirname, dirs[file.fieldname] || '../public/uploads/misc');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${file.fieldname}_${Date.now()}${ext}`);
  }
});
const testUpload = multer({
  storage: testStorage,
  limits: { fileSize: 150 * 1024 * 1024 }
});

// ====================================================
// EXAM DATES
// ====================================================
router.get('/exam-dates', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const exams = db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM registrations r WHERE r.exam_id = e.id) as total_registrations,
        (SELECT COUNT(*) FROM registrations r WHERE r.exam_id = e.id AND r.payment_status='approved') as approved_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.exam_id = e.id AND r.payment_status='pending') as pending_count
      FROM exam_dates e ORDER BY e.exam_date DESC, e.exam_time DESC
    `).all();
    res.json(exams);
  } catch(e) {
    console.error('exam-dates GET:', e.message);
    res.status(500).json({ error: 'Ma\'lumot olishda xato: ' + e.message });
  }
});

router.post('/exam-dates', verifyAdminToken, (req, res) => {
  try {
    const { title, exam_date, exam_time, price, max_students, description } = req.body;
    if (!title || !exam_date || !exam_time || price === undefined) {
      return res.status(400).json({ error: 'Sarlavha, sana, vaqt va narx kerak' });
    }
    const db = getDB();
    const result = db.prepare(
      `INSERT INTO exam_dates (title, exam_date, exam_time, price, max_students, description)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(title, exam_date, exam_time, parseInt(price), parseInt(max_students) || 50, description || '');
    res.json({ success: true, id: result.lastInsertRowid });
  } catch(e) {
    console.error('exam-dates POST:', e.message);
    res.status(500).json({ error: 'Qo\'shishda xato: ' + e.message });
  }
});

router.put('/exam-dates/:id', verifyAdminToken, (req, res) => {
  try {
    const { title, exam_date, exam_time, price, max_students, description, is_active } = req.body;
    const db = getDB();
    db.prepare(
      `UPDATE exam_dates SET title=?, exam_date=?, exam_time=?, price=?, max_students=?, description=?, is_active=?
       WHERE id=?`
    ).run(title, exam_date, exam_time, parseInt(price), parseInt(max_students), description, is_active ? 1 : 0, req.params.id);
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/exam-dates/:id', verifyAdminToken, (req, res) => {
  try {
    getDB().prepare('UPDATE exam_dates SET is_active=0 WHERE id=?').run(req.params.id);
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ====================================================
// TEST UPLOAD
// ====================================================
router.post('/upload-test/:examId', verifyAdminToken,
  testUpload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'listening_file', maxCount: 1 },
    { name: 'reading_file', maxCount: 1 },
    { name: 'task1_image', maxCount: 1 }
  ]),
  (req, res) => {
    try {
      const examId = parseInt(req.params.examId);
      const db = getDB();
      const exam = db.prepare('SELECT id FROM exam_dates WHERE id=?').get(examId);
      if (!exam) return res.status(404).json({ error: 'Imtihon topilmadi' });

      const f = req.files || {};
      const get = (field, subdir) => f[field] ? `/uploads/${subdir}/${f[field][0].filename}` : null;

      const audioPath    = get('audio', 'audio');
      const listenFile   = get('listening_file', 'listening');
      const readFile     = get('reading_file', 'reading');
      const task1Img     = get('task1_image', 'images');
      const { writing_task1_topic, writing_task2_topic,
              listening_duration, reading_duration, writing_duration } = req.body;

      const existing = db.prepare('SELECT id FROM tests WHERE exam_id=?').get(examId);
      if (existing) {
        db.prepare(`
          UPDATE tests SET
            listening_file   = COALESCE(?, listening_file),
            listening_audio  = COALESCE(?, listening_audio),
            listening_duration = COALESCE(NULLIF(?,0), listening_duration),
            reading_file     = COALESCE(?, reading_file),
            reading_duration = COALESCE(NULLIF(?,0), reading_duration),
            writing_task1_image = COALESCE(?, writing_task1_image),
            writing_task1_topic = COALESCE(NULLIF(?,''), writing_task1_topic),
            writing_task2_topic = COALESCE(NULLIF(?,''), writing_task2_topic),
            writing_duration = COALESCE(NULLIF(?,0), writing_duration)
          WHERE exam_id=?
        `).run(
          listenFile, audioPath, parseInt(listening_duration)||0,
          readFile, parseInt(reading_duration)||0,
          task1Img, writing_task1_topic||'', writing_task2_topic||'',
          parseInt(writing_duration)||0, examId
        );
      } else {
        db.prepare(`
          INSERT INTO tests
            (exam_id,listening_file,listening_audio,listening_duration,
             reading_file,reading_duration,
             writing_task1_image,writing_task1_topic,writing_task2_topic,writing_duration)
          VALUES (?,?,?,?,?,?,?,?,?,?)
        `).run(
          examId, listenFile, audioPath, parseInt(listening_duration)||40,
          readFile, parseInt(reading_duration)||60,
          task1Img, writing_task1_topic||'', writing_task2_topic||'',
          parseInt(writing_duration)||60
        );
      }
      res.json({ success: true, message: 'Test fayllari yuklandi' });
    } catch(e) {
      console.error('upload-test:', e.message);
      res.status(500).json({ error: 'Yuklashda xato: ' + e.message });
    }
  }
);

// ====================================================
// PAYMENTS  — Transaction bilan (atomic)
// ====================================================
router.get('/payments', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const { status } = req.query;
    let sql = `
      SELECT p.*, u.full_name, u.phone, e.title as exam_title, e.exam_date, e.exam_time
      FROM payments p
      JOIN users u ON p.user_id = u.id
      JOIN exam_dates e ON p.exam_id = e.id
      ${status ? 'WHERE p.status = ?' : ''}
      ORDER BY p.created_at DESC
    `;
    const rows = status ? db.prepare(sql).all(status) : db.prepare(sql).all();
    res.json(rows);
  } catch(e) {
    console.error('payments GET:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ✅ APPROVE — full transaction
router.put('/payments/:id/approve', verifyAdminToken, (req, res) => {
  try {
    const payId = parseInt(req.params.id);
    const adminId = req.admin.id;
    const db = getDB();

    // Read first (outside transaction is fine for reads)
    const payment = db.prepare('SELECT * FROM payments WHERE id=?').get(payId);
    if (!payment) return res.status(404).json({ error: 'To\'lov topilmadi' });
    if (payment.status === 'approved') return res.json({ success: true, message: 'Allaqachon tasdiqlangan' });

    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=?').get(payment.exam_id);
    if (!exam) return res.status(404).json({ error: 'Imtihon topilmadi' });

    // ATOMIC: update payments + registrations + notifications together
    withTransaction(() => {
      db.prepare(
        `UPDATE payments SET status='approved', updated_at=datetime('now') WHERE id=?`
      ).run(payId);

      db.prepare(
        `UPDATE registrations SET payment_status='approved', approved_at=datetime('now'), approved_by=?
         WHERE user_id=? AND exam_id=?`
      ).run(adminId, payment.user_id, payment.exam_id);

      db.prepare(
        `INSERT INTO notifications (user_id, title, message, type) VALUES (?,?,?,?)`
      ).run(
        payment.user_id,
        'To\'lovingiz tasdiqlandi! ✅',
        `${exam.title} uchun to'lovingiz tasdiqlandi. Imtihon ${exam.exam_date} kuni soat ${exam.exam_time}da boshlanadi.`,
        'success'
      );
    });

    res.json({ success: true, message: 'To\'lov tasdiqlandi' });
  } catch(e) {
    console.error('approve payment:', e.message);
    res.status(500).json({ error: 'Tasdiqlashda xato: ' + e.message });
  }
});

// ❌ REJECT — full transaction
router.put('/payments/:id/reject', verifyAdminToken, (req, res) => {
  try {
    const payId = parseInt(req.params.id);
    const { reason } = req.body;
    const db = getDB();

    const payment = db.prepare('SELECT * FROM payments WHERE id=?').get(payId);
    if (!payment) return res.status(404).json({ error: 'To\'lov topilmadi' });
    if (payment.status === 'rejected') return res.json({ success: true });

    const exam = db.prepare('SELECT * FROM exam_dates WHERE id=?').get(payment.exam_id);

    withTransaction(() => {
      db.prepare(
        `UPDATE payments SET status='rejected', admin_note=?, updated_at=datetime('now') WHERE id=?`
      ).run(reason || '', payId);

      db.prepare(
        `UPDATE registrations SET payment_status='rejected' WHERE user_id=? AND exam_id=?`
      ).run(payment.user_id, payment.exam_id);

      db.prepare(
        `INSERT INTO notifications (user_id, title, message, type) VALUES (?,?,?,?)`
      ).run(
        payment.user_id,
        'To\'lovingiz rad etildi ❌',
        `${exam ? exam.title : ''} uchun to'lovingiz rad etildi.${reason ? ' Sabab: ' + reason : ' Qayta urinib ko\'ring.'}`,
        'error'
      );
    });

    res.json({ success: true });
  } catch(e) {
    console.error('reject payment:', e.message);
    res.status(500).json({ error: 'Rad etishda xato: ' + e.message });
  }
});

// ====================================================
// USERS
// ====================================================
router.get('/users', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const users = db.prepare(`
      SELECT u.*,
        (SELECT COUNT(*) FROM registrations r WHERE r.user_id=u.id AND r.payment_status='approved') as total_exams
      FROM users u ORDER BY u.created_at DESC
    `).all();
    res.json(users);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/users/:id/toggle', verifyAdminToken, (req, res) => {
  try {
    getDB().prepare('UPDATE users SET is_active=CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=?').run(req.params.id);
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ====================================================
// RESULTS
// ====================================================
router.get('/results', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const results = db.prepare(`
      SELECT r.*, u.full_name, u.phone, e.title as exam_title, e.exam_date
      FROM results r
      JOIN users u ON r.user_id=u.id
      JOIN exam_dates e ON r.exam_id=e.id
      ORDER BY r.created_at DESC
    `).all();
    res.json(results);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/results', verifyAdminToken, (req, res) => {
  try {
    const { user_id, exam_id, listening_score, reading_score, writing_score, feedback } = req.body;
    const L = parseFloat(listening_score) || 0;
    const R = parseFloat(reading_score) || 0;
    const W = parseFloat(writing_score) || 0;
    const overall = ((L + R + W) / 3).toFixed(1);
    const db = getDB();

    withTransaction(() => {
      const existing = db.prepare('SELECT id FROM results WHERE user_id=? AND exam_id=?').get(user_id, exam_id);
      if (existing) {
        db.prepare(
          `UPDATE results SET listening_score=?,reading_score=?,writing_score=?,overall_score=?,feedback=? WHERE id=?`
        ).run(L, R, W, overall, feedback || '', existing.id);
      } else {
        db.prepare(
          `INSERT INTO results (user_id,exam_id,listening_score,reading_score,writing_score,overall_score,feedback)
           VALUES (?,?,?,?,?,?,?)`
        ).run(user_id, exam_id, L, R, W, overall, feedback || '');
      }
    });

    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/results/:id/publish', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const result = db.prepare(
      `SELECT r.*, u.full_name, e.title FROM results r
       JOIN users u ON r.user_id=u.id JOIN exam_dates e ON r.exam_id=e.id WHERE r.id=?`
    ).get(req.params.id);
    if (!result) return res.status(404).json({ error: 'Natija topilmadi' });

    withTransaction(() => {
      db.prepare(`UPDATE results SET is_published=1, published_at=datetime('now') WHERE id=?`).run(req.params.id);
      db.prepare(`INSERT INTO notifications (user_id,title,message,type) VALUES (?,?,?,?)`)
        .run(
          result.user_id,
          'Natijangiz e\'lon qilindi! 🎯',
          `${result.title} imtihoni natijangiz: Overall Band ${result.overall_score}`,
          'success'
        );
    });

    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ====================================================
// POSTS
// ====================================================
router.get('/posts', verifyAdminToken, (req, res) => {
  try {
    res.json(getDB().prepare('SELECT * FROM posts ORDER BY created_at DESC').all());
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/posts', verifyAdminToken, (req, res) => {
  try {
    const { title, content, image, is_published } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'Sarlavha va matn kerak' });
    const r = getDB().prepare(
      'INSERT INTO posts (title,content,image,author_id,is_published) VALUES (?,?,?,?,?)'
    ).run(title, content, image || null, req.admin.id, is_published === false ? 0 : 1);
    res.json({ success: true, id: r.lastInsertRowid });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.put('/posts/:id', verifyAdminToken, (req, res) => {
  try {
    const { title, content, image, is_published } = req.body;
    getDB().prepare(
      `UPDATE posts SET title=?,content=?,image=?,is_published=?,updated_at=datetime('now') WHERE id=?`
    ).run(title, content, image || null, is_published ? 1 : 0, req.params.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.delete('/posts/:id', verifyAdminToken, (req, res) => {
  try {
    getDB().prepare('DELETE FROM posts WHERE id=?').run(req.params.id);
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ====================================================
// LIVE MONITOR
// ====================================================
router.get('/live-monitor', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const sessions = db.prepare(`
      SELECT ts.*, u.full_name, u.phone, e.title as exam_title, e.exam_date, e.exam_time,
        (SELECT COUNT(*) FROM test_answers ta WHERE ta.session_id=ts.id AND ta.section='listening') as listening_answers,
        (SELECT COUNT(*) FROM test_answers ta WHERE ta.session_id=ts.id AND ta.section='reading')  as reading_answers,
        (SELECT COUNT(*) FROM test_answers ta WHERE ta.session_id=ts.id AND ta.section='writing')  as writing_answers
      FROM test_sessions ts
      JOIN users u ON ts.user_id=u.id
      JOIN exam_dates e ON ts.exam_id=e.id
      WHERE ts.status='in_progress'
      ORDER BY ts.started_at DESC
    `).all();
    res.json(sessions);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Submissions for grading
router.get('/submissions/:examId', verifyAdminToken, (req, res) => {
  try {
    const db = getDB();
    const subs = db.prepare(`
      SELECT ta.*, u.full_name, u.phone, ts.status as session_status
      FROM test_answers ta
      JOIN users u ON ta.user_id=u.id
      JOIN test_sessions ts ON ta.session_id=ts.id
      WHERE ta.exam_id=? ORDER BY u.full_name, ta.section
    `).all(req.params.examId);
    res.json(subs);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
