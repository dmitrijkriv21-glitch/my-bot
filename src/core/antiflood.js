import { cache } from './cache.js';
import { nowUnix, secondsWord } from './utils.js';
import { userMention } from '../vk/api.js';

export function checkCommandFlood(userId, peerId, command, timeout = 5) {
  const key = `af_${userId}_${peerId}`;
  const data = cache.get(key) || {};
  const t = nowUnix();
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