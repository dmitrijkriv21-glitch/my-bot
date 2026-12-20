import { config } from './config.js';
import { db } from './src/db/database.js';
import { LongPoll } from './src/vk/longpoll.js';
import { Message } from './src/vk/message.js';
import { handle } from './src/commands/index.js';
import { tickMafia } from './src/commands/games_mafia.js';
import { sendEventAnswer } from './src/vk/api.js';
import { cache } from './src/core/cache.js';
import { containsMat } from './src/core/filters.js';
import { emojiCount } from './src/core/utils.js';
import { handleRouletteComment } from './src/core/roulette.js';
import { tickCaptcha } from './src/core/captcha.js';
import { tickEconomy } from './src/core/economy.js';
import { tickReports } from './src/commands/ls_cmds.js';

// Глобальный кэш (нужен фильтрам)
global.cache = cache;

console.log('🚀 GrandManager запускается...');
console.log('Group ID:', config.groupId);
console.log('Владельцы:', config.owners);

const lp = new LongPoll();
if (!(await lp.init())) {
  console.error('❌ LongPoll не инициализирован. Проверь токен и groupId.');
  process.exit(1);
}

// Тикер мафии
setInterval(() => tickMafia().catch(e => console.error('[TICK]', e)), 3000);
// Тикеры капчи, тикетов и экономики
setInterval(() => tickCaptcha().catch(e => console.error('[CAPTCHA TICK]', e)), 15_000);
setInterval(() => tickReports().catch(e => console.error('[REPORTS TICK]', e)), 60_000);
setInterval(() => tickEconomy().catch(e => console.error('[ECONOMY TICK]', e)), 300_000);
// Health-check LongPoll
setInterval(() => { lp.healthCheck(); }, 60_000);

console.log('✅ Бот запущен. Ожидание событий...\n');

let processed = 0;
const seenUpdates = new Map();

function isDuplicateUpdate(key) {
  if (!key) return false;
  const now = Date.now();
  const prev = seenUpdates.get(key);
  if (prev && now - prev < 60_000) return true;
  seenUpdates.set(key, now);
  if (seenUpdates.size > 1000) {
    for (const [k, t] of seenUpdates) {
      if (now - t > 120_000) seenUpdates.delete(k);
    }
  }
  return false;
}

function trackStats(msg) {
  if (!msg.IsChat || msg.FromId <= 0 || msg.ActionType) return;
  const peer = db.peer(msg.PeerId);
  if (!peer.active) return;

  const now = new Date();
  const dateKey = `${now.getFullYear()}_${now.getMonth() + 1}_${now.getDate()}`;
  const text = msg.Text || '';
  const normalized = text.trim();
  const atts = msg.Attachments || [];
  const cnt = t => atts.filter(a => a.type === t).length;
  const values = {
    messages: 1,
    commands: config.prefixes.includes(text[0]) ? 1 : 0,
    words: normalized ? normalized.split(/\s+/).length : 0,
    obscen_words: normalized && containsMat(normalized) ? 1 : 0,
    symbols: text.length,
    voices: cnt('audio_message'),
    photos: cnt('photo'),
    videos: cnt('video'),
    audios: cnt('audio'),
    posts: cnt('wall'),
    stickers: cnt('sticker'),
    smiles: emojiCount(text),
  };

  for (const uid of [msg.FromId, -1]) {
    for (const [field, val] of Object.entries(values)) {
      if (val) db.statsInc(msg.PeerId, dateKey, uid, field, val);
    }
  }
}

while (true) {
  try {
    const updates = await lp.poll();
    for (const update of updates) {
      const type = update.type;
      const obj = update.object;

      // ==== Сообщения (в т.ч. callback, edit) ====
      if (type === 'message_new' || type === 'message_edit' || type === 'message_event') {
        processed++;
        const msg = Message.parse(obj);
        msg.IsEdit = type === 'message_edit';
        msg.IsNew = type === 'message_new';

        // Защита от повторной доставки одного и того же события LongPoll
        let dedupKey = null;
        if (type === 'message_event') {
          const eventId = obj?.event_id || msg.EventId;
          dedupKey = eventId ? `evt:${eventId}` : null;
        } else if (type === 'message_new') {
          dedupKey = `msg:${msg.PeerId}:${msg.Id}:${msg.ConversationMessageId}`;
        }
        if (isDuplicateUpdate(dedupKey)) continue;

        if (type === 'message_new') {
          try { trackStats(msg); } catch (e) { console.error('[STATS]', e); }
        }

        // Callback - быстрый ответ
        if (type === 'message_event' && msg.EventId) {
          await sendEventAnswer(msg.EventId, msg.FromId, msg.PeerId, 'Команда выполнена.').catch(()=>{});
        }

        // Асинхронная обработка
        handle(msg).catch(e => console.error('[HANDLE]', e));
      }

      // ==== Пользователь разрешил/запретил сообщения ====
      if (type === 'message_allow') {
        const uid = obj?.user_id;
        if (uid) db.setAccount(uid, { accept_ls: 1 });
      }
      if (type === 'message_deny') {
        const uid = obj?.user_id;
        if (uid) db.setAccount(uid, { accept_ls: 0 });
      }

      // ==== Рулетка в комментариях ====
      if (type === 'wall_reply_new') {
        handleRouletteComment(obj).catch(e => console.error('[ROULETTE]', e));
      }
    }
  } catch (e) {
    console.error('[LP LOOP]', e.message);
    await new Promise(r => setTimeout(r, 3000));
  }
}