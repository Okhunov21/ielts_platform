const TelegramBot = require('node-telegram-bot-api');

let bot;
const ADMIN_CHAT = process.env.TELEGRAM_ADMIN_CHAT_ID;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_USERNAME = process.env.TELEGRAM_USERNAME || 'shuhrtvcc';

function getBot() {
  if (!bot && BOT_TOKEN && BOT_TOKEN !== 'your_telegram_bot_token_here') {
    try {
      bot = new TelegramBot(BOT_TOKEN, { polling: false });
    } catch (e) {
      console.log('Telegram bot ulanmadi:', e.message);
    }
  }
  return bot;
}

async function sendPaymentNotification(user, exam, paymentId, checkImagePath) {
  const b = getBot();
  if (!b) {
    console.log('Telegram bot sozlanmagan. Payment ID:', paymentId);
    return null;
  }

  const text = `💳 *YANGI TO'LOV*\n\n` +
    `👤 *Foydalanuvchi:* ${user.full_name}\n` +
    `📱 *Telefon:* ${user.phone}\n` +
    `📝 *Imtihon:* ${exam.title}\n` +
    `📅 *Sana:* ${exam.exam_date} ${exam.exam_time}\n` +
    `💰 *Summa:* ${exam.price.toLocaleString()} UZS\n` +
    `🆔 *Payment ID:* ${paymentId}\n\n` +
    `✅ Tasdiqlash uchun: /approve_${paymentId}\n` +
    `❌ Rad etish uchun: /reject_${paymentId}`;

  try {
    let msg;
    const chatId = ADMIN_CHAT || `@${ADMIN_USERNAME}`;
    
    if (checkImagePath) {
      msg = await b.sendPhoto(chatId, checkImagePath, { 
        caption: text, 
        parse_mode: 'Markdown' 
      });
    } else {
      msg = await b.sendMessage(chatId, text, { parse_mode: 'Markdown' });
    }
    return msg?.message_id;
  } catch (e) {
    console.log('Telegram xato:', e.message);
    return null;
  }
}

async function sendResultNotification(user, result, exam) {
  const b = getBot();
  if (!b) return;

  const text = `🎯 *NATIJANGIZ E'LON QILINDI*\n\n` +
    `👤 ${user.full_name}\n` +
    `📝 ${exam.title}\n\n` +
    `🎧 Listening: ${result.listening_score || '-'}\n` +
    `📖 Reading: ${result.reading_score || '-'}\n` +
    `✍️ Writing: ${result.writing_score || '-'}\n` +
    `⭐ *Overall: ${result.overall_score || '-'} Band*\n\n` +
    `CDI IELTS Mock Platform`;

  try {
    const chatId = ADMIN_CHAT;
    if (chatId) await b.sendMessage(chatId, text, { parse_mode: 'Markdown' });
  } catch (e) {
    console.log('Result notification xato:', e.message);
  }
}

async function setupBotCommands(approveCallback, rejectCallback) {
  const b = getBot();
  if (!b) return;

  b.on('message', async (msg) => {
    const text = msg.text || '';
    
    if (text.startsWith('/approve_')) {
      const paymentId = parseInt(text.replace('/approve_', ''));
      if (!isNaN(paymentId)) {
        await approveCallback(paymentId, msg.chat.id);
      }
    } else if (text.startsWith('/reject_')) {
      const paymentId = parseInt(text.replace('/reject_', ''));
      if (!isNaN(paymentId)) {
        await rejectCallback(paymentId, msg.chat.id);
      }
    }
  });

  console.log('✅ Telegram bot commands setup done');
}

module.exports = { sendPaymentNotification, sendResultNotification, setupBotCommands, getBot };
