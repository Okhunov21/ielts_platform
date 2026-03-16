# 🚀 Serverga Deploy Qilish (To'liq Qo'llanma)

## Muammo diagnostikasi

Agar login ishlamasa, brauzer Console (F12) da qaysi xato chiqayotganini ko'ring:
- `Failed to fetch` → server ishlamayapti yoki port to'g'ri emas
- `401 Unauthorized` → token muammosi
- `403 Forbidden` → rol muammosi
- `500 Server error` → server logini tekshiring: `pm2 logs ielts`

---

## Ubuntu/VPS ga o'rnatish

### 1. Node.js 22 o'rnatish
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version  # v22.x.x bo'lishi kerak
```

### 2. PM2 o'rnatish
```bash
sudo npm install -g pm2
```

### 3. Loyihani yuklash
```bash
# Fayllarni /var/www/ielts-platform ga ko'chiring
mkdir -p /var/www/ielts-platform
cd /var/www/ielts-platform
# zip faylni serverga yuklang, keyin:
unzip cdi-ielts-platform.zip
cd ielts-platform
```

### 4. Paketlarni o'rnatish
```bash
npm install
```

### 5. .env faylni sozlash
```bash
nano .env
```
`.env` ichida:
```
PORT=3000
NODE_ENV=production
JWT_SECRET=bu_yerga_o_z_maxfiy_kalitingizni_yozing_kamida_32_belgi
TELEGRAM_BOT_TOKEN=botning_tokeni_bu_yerga
TELEGRAM_ADMIN_CHAT_ID=telegram_chat_id_bu_yerga
```

### 6. PM2 bilan ishga tushirish
```bash
pm2 start server.js --name ielts --env production
pm2 save
pm2 startup   # server qayta ishga tushganda ham avtomatik start
```

### 7. Nginx o'rnatish va sozlash
```bash
sudo apt install nginx
sudo cp nginx.conf /etc/nginx/sites-available/ielts
# nginx.conf ichidagi "sizningdomain.com" ni o'zgartiring
sudo nano /etc/nginx/sites-available/ielts

sudo ln -s /etc/nginx/sites-available/ielts /etc/nginx/sites-enabled/
sudo nginx -t   # konfiguratsiyani tekshirish
sudo systemctl reload nginx
```

### 8. SSL (HTTPS) — ixtiyoriy
```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d sizningdomain.com -d www.sizningdomain.com
```

---

## Panel URL lari

| Panel | URL |
|-------|-----|
| User  | https://sizningdomain.com/ |
| Admin | https://sizningdomain.com/admin |
| Owner | https://sizningdomain.com/owner |

## Default loginlar

| Panel | Login | Parol |
|-------|-------|-------|
| Owner | `ogabek` | `dragon1234` |
| Admin | `admin` | `admin123` |

---

## PM2 buyruqlari

```bash
pm2 logs ielts        # loglarni ko'rish
pm2 restart ielts     # qayta ishga tushirish
pm2 stop ielts        # to'xtatish
pm2 status            # holat
```

## Muammo hal qilish

**"better-sqlite3 build failed" xatosi:**
```bash
# Node 22 ishlatish tavsiya (built-in sqlite bor)
nvm use 22
# YOKI Node 20:
nvm use 20
npm install
```

**Port band:**
```bash
sudo lsof -i :3000
sudo kill -9 <PID>
```

**Database reset:**
```bash
rm database/cdi_ielts.db
node database/init.js
pm2 restart ielts
```
