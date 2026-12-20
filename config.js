import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Загрузка переменных окружения из .env (без внешних зависимостей)
try {
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  }
} catch {}

export const config = {
  // Токен группы (Управление → Работа с API → Создать ключ)
  token: process.env.VK_TOKEN || '',

  // ID группы (без минуса)
  groupId: Number(process.env.VK_GROUP_ID) || 236827296,

  // Super-админы бота (через запятую)
  owners: (process.env.OWNERS || '820345193').split(',').map(Number),

  // ChatID (peer_id беседы = 2000000000 + chat_id)
  chatId: 2_000_000_000,

  // Короткий ID бота (используется как -groupId)
  get botId() { return -this.groupId; },

  // Префиксы команд
  prefixes: ['!', '/', '+', '-'],

  // БД
  dbPath: process.env.DATABASE_PATH || './bot.db',

  // LongPoll
  lpWait: 25,

  // Курс евро (для обмена)
  euroCourse: 90,

  // Цена VIP в рублях
  rateVip: 500_000,

  // Цена рейтинга в рублях
  rateRating: 1_000,

  // Пользовательский токен для команд, требующих VK API от имени пользователя
  // (например, /stickers - gifts.getCatalog). Оставь пустым, если не нужно.
  tokenUser: process.env.VK_USER_TOKEN || '',
  tokenUserId: Number(process.env.VK_USER_ID) || 0,

  // VIP лимиты
  vip: {
    peersBase: 4,
    unitesBase: 4,
    peersVip: [7, 12, 16, 20, 25],
    unitesVip: [6, 9, 12, 15, 18],
  }
};