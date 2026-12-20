import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { cache } from './cache.js';
import { formatMoney } from './utils.js';
import { awardAchievement } from './economy.js';

// Рулетка в комментариях (wall_reply_new)
export async function handleRouletteComment(obj) {
  try {
    const userId = Number(obj.from_id);
    if (!userId || userId <= 0) return;
    const text = String(obj.text || '').toLowerCase();
    if (!text.includes('рулетка')) return;

    const key = `roulette_${userId}`;
    if (cache.get(key)) return; // лимит: раз в 4 часа
    cache.set(key, 1, 240);

    const roll = Math.random();
    let resultText;
    if (roll < 0.05) {
      db.slave(userId);
      db.exec(`UPDATE slaves SET armours = armours + 1 WHERE user_id = @u`, { u: userId });
      resultText = '🎁 Рулетка: выигрыш - цепи для рабов (1 шт.)!';
    } else {
      const prize = 1000 + Math.floor(Math.random() * 9001);
      const acc = db.account(userId);
      db.setAccount(userId, { rubs: acc.rubs + prize });
      resultText = `🎰 Рулетка: выигрыш ${formatMoney(prize)}!`;
    }
    awardAchievement(userId, 'roulette_winner');

    db.log(0, 15, 0, userId, 'сыграл в рулетку в комментариях', resultText);
    const postId = obj.post_id;
    if (postId) {
      await api.call('wall.createComment', {
        owner_id: -config.groupId,
        post_id: postId,
        from_group: 1,
        message: `[id${userId}|Пользователь], ${resultText}`
      });
    }
    await api.sendMessage(userId, resultText).catch(() => {});
  } catch (e) {
    console.error('[ROULETTE]', e.message);
  }
}
