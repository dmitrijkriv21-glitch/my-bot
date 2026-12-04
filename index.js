import { config } from './config.js';
import { db } from './src/db/database.js';
import { LongPoll } from './src/vk/longpoll.js';
import { Message } from './src/vk/message.js';
import { handle } from './src/commands/index.js';
import { tickMafia } from './src/commands/games_mafia.js';
import { sendEventAnswer } from './src/vk/api.js';
import { cache } from './src/core/cache.js';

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

// Периодическое «ничего» — оставлено для совместимости
setInterval(() => {}, 60_000);

console.log('✅ Бот запущен. Ожидание событий...\n');

let processed = 0;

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

        // Callback — быстрый ответ
        if (msg.IsCallback && msg.EventId) {
          await sendEventAnswer(msg.EventId, msg.FromId, msg.PeerId, 'Команда выполнена.').catch(()=>{});
        }

        // Асинхронная обработка
        handle(msg).catch(e => console.error('[HANDLE]', e));
      }

      // ==== Рулетка в комментариях ====
      if (type === 'wall_reply_new') {
        const text = (obj.text || '').toLowerCase();
        if (text.includes('рулетка')) {
          console.log('[ROULETTE]', obj.from_id, 'крутит рулетку');
        }
      }
    }
  } catch (e) {
    console.error('[LP LOOP]', e.message);
    await new Promise(r => setTimeout(r, 3000));
  }
}