# CDI IELTS Mock Platform

## ⚡ Tez Boshlash

### Talablar
- **Node.js v22+** (tavsiya etiladi) — built-in sqlite ishlatadi, hech narsa kerak emas
- **Yoki Node.js v18/v20** — better-sqlite3 o'rnatiladi

---

## 🔧 Node.js Versiyasini Tekshirish

```bash
node --version
```

### ❌ Node.js v24 da "better-sqlite3" xatosi kelsa:

**Yechim 1 — Node 22 ga o'tish (tavsiya)**
```bash
# nvm bilan (Mac/Linux)
nvm install 22
nvm use 22
node --version  # v22.x.x bo'lishi kerak
npm install
npm start
```

**Yechim 2 — Node 22ni to'g'ridan-to'g'ri o'rnatish**
- https://nodejs.org/en/download dan "22 LTS" yuklab oling

**Yechim 3 — Node 24 bilan better-sqlite3 qayta build qilish**
```bash
npm install --build-from-source
```
*(Xcode Command Line Tools kerak: `xcode-select --install`)*

---

## 🚀 O'rnatish

```bash
# 1. Paketlarni o'rnating
npm install

# 2. .env faylini sozlang (ixtiyoriy - Telegram uchun)
# .env faylini oching va to'ldiring

# 3. Ishga tushiring
npm start
```

**Brauzerda:**
- 👤 User:  http://localhost:3000
- 🛡️ Admin: http://localhost:3000/admin
- 👑 Owner: http://localhost:3000/owner

---

## 🔑 Default Login

| Panel | URL | Login | Parol |
|-------|-----|-------|-------|
| User  | `/` | Ro'yxatdan o'ting | — |
| Admin | `/admin` | `admin` | `admin123` |
| Owner | `/owner` | `ogabek` | `dragon1234` |

---

## 📱 Telegram Bot Sozlash

1. Telegram da `@BotFather` ga yozing
2. `/newbot` → bot nomi → username
3. Token oling
4. `.env` faylga:
```env
TELEGRAM_BOT_TOKEN=7xxxxxxxxx:AAxxxxxxxxxxxxxxxxxx
TELEGRAM_ADMIN_CHAT_ID=your_chat_id
```

Chat ID olish: `@userinfobot` ga `/start` yuboring.

---

## 🌐 Serverga Deploy

### PM2 bilan (VPS/Ubuntu)
```bash
# Node.js o'rnatish
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# PM2 o'rnatish
npm install -g pm2

# Loyihani yuklash va ishga tushirish
cd /var/www/ielts-platform
npm install
pm2 start server.js --name ielts
pm2 save && pm2 startup
```

### Nginx (domain uchun)
```nginx
server {
    listen 80;
    server_name sizningdomain.com;
    client_max_body_size 100M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

```bash
# SSL
sudo certbot --nginx -d sizningdomain.com
```

---

## 📁 Fayl Tuzilmasi

```
ielts-platform/
├── server.js              ← Asosiy server
├── package.json
├── .env                   ← Sozlamalar
├── database/
│   ├── init.js           ← DB yaratish (Node 22 built-in + better-sqlite3 fallback)
│   └── db.js             ← DB singleton
├── middleware/
│   └── auth.js           ← JWT xavfsizlik
├── routes/
│   ├── auth.js           ← Login/Register
│   ├── user.js           ← User API
│   ├── admin.js          ← Admin API
│   └── owner.js          ← Owner API
├── config/
│   └── telegram.js       ← Telegram bot
└── public/
    ├── index.html        ← Butun frontend (SPA)
    └── uploads/          ← Yuklangan fayllar
```

---

## ✅ Xususiyatlar

**User Panel:**
- Ro'yxatdan o'tish / Login
- Exam Dates — upcoming mocklar
- To'lov cheki yuborish (Telegram ga ketadi)
- Countdown — test vaqtini kutish
- Test interfeysi: Listening → 5 daqiqa break → Reading → 5 daqiqa break → Writing
- My Results — band score tarixi
- Settings — profil va parol o'zgartirish

**Admin Panel:**
- To'lovlarni tasdiqlash/rad etish
- Foydalanuvchilar ro'yxati
- Exam dates CRUD + narx belgilash
- Test fayllari yuklash (PDF, audio, rasm)
- Natijalar kiritish va e'lon qilish
- Live Monitor — real-time test holati
- Postlar boshqarish

**Owner Panel:**
- Oylik/kunlik daromad grafigi
- Barcha to'lovlar tarixi
- Barcha natijalar
- Admin boshqarish (qo'shish/bloklash)
- Tizim holati
- Parol o'zgartirish

---

## 🔒 Xavfsizlik
- JWT token (7 kun)
- bcrypt hash (12 rounds)
- Rate limiting
- Helmet.js
- Multer file validation
- SQL injection himoyasi (prepared statements)

---
*CDI IELTS Mock Platform v1.0*
# ielts-platform
# ielts-platform
# ielts-platform
# new
# new
# new
# ielts_platform
# ielts_platform
