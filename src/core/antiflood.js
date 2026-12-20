import { cache } from './cache.js';
import { nowUnix, secondsWord } from './utils.js';
import { userMention } from '../vk/api.js';

export function checkCommandFlood(userId, peerId, command, timeout = 5) {
  const t = nowUnix();

  // Общий лимит частоты команд: не более 12 команд за 30 секунд
  const gKey = `af_global_${userId}_${peerId}`;
  const stamps = (cache.get(gKey) || []).filter(x => x > t - 30);
  if (stamps.length >= 12) {
    const wait = Math.max(1, stamps[0] + 30 - t);
    const noticeKey = `af_global_notice_${userId}_${peerId}`;
    let sendMessage = null;
    if (!cache.get(noticeKey)) {
      cache.set(noticeKey, 1, 0.5);
      sendMessage = `Слишком много команд подряд. Подождите ${wait} ${secondsWord(wait)}.`;
    }
    return { allowed: false, wait, sendMessage };
  }
  stamps.push(t);
  cache.set(gKey, stamps, 1);

  const key = `af_${userId}_${peerId}`;
  const data = cache.get(key) || {};
  const next = t + timeout;

  if (!data[command] || data[command] <= t) {
    data[command] = next;
    delete data[command + '_send'];
    cache.set(key, data, timeout / 60 + 1);
    return { allowed: true };
  }

  if (!data[command + '_send']) {
    const wait = data[command] - t;
    data[command + '_send'] = 1;
    cache.set(key, data, timeout / 60 + 1);
    return {
      allowed: false,
      wait,
      sendMessage: `${userMention(userId).replace('Пользователь', 'Вам').replace('Сообщество', 'Вам')} нельзя так часто использовать данную команду. Подождите ${wait} ${secondsWord(wait)}`
    };
  }
  return { allowed: false, wait: data[command] - t, sendMessage: null };
}