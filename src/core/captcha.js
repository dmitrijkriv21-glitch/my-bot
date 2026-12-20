import * as api from '../vk/api.js';
import { modLog } from './modlog.js';

const pending = new Map();

const keyOf = (peerId, userId) => `${peerId}_${userId}`;

export async function startCaptcha(peerId, userId) {
  const a = 2 + Math.floor(Math.random() * 8);
  const b = 2 + Math.floor(Math.random() * 8);
  pending.set(keyOf(peerId, userId), {
    answer: String(a + b),
    tries: 0,
    expires: Date.now() + 5 * 60_000,
    peerId,
    userId
  });
  await api.sendMessage(peerId,
    `${api.mention(userId, 'Новый участник')}, проверка на человека: решите пример <b>${a} + ${b} = ?</b><br>Ответьте числом в чат в течение 5 минут.`,
    { disable_mentions: false }
  );
}

export function hasCaptcha(peerId, userId) {
  return pending.has(keyOf(peerId, userId));
}

export function cancelCaptcha(peerId, userId) {
  pending.delete(keyOf(peerId, userId));
}

export async function checkCaptcha(peerId, userId, text) {
  const key = keyOf(peerId, userId);
  const c = pending.get(key);
  if (!c) return 'none';
  if (Date.now() > c.expires) {
    pending.delete(key);
    await api.sendMessage(peerId, `${api.mention(userId, 'Участник')} не прошёл проверку - исключён.`);
    await api.kickUser(peerId, userId);
    await modLog(peerId, 'Исключён за непройденную капчу', 0, userId);
    return 'kicked';
  }
  const m = String(text || '').match(/-?\d+/);
  const answer = m ? m[0] : null;
  if (answer === c.answer) {
    pending.delete(key);
    await api.sendMessage(peerId, `${api.mention(userId, 'Участник')} успешно прошёл проверку.`);
    return 'ok';
  }
  c.tries++;
  if (c.tries >= 3) {
    pending.delete(key);
    await api.sendMessage(peerId, `${api.mention(userId, 'Участник')} не прошёл проверку - исключён.`);
    await api.kickUser(peerId, userId);
    await modLog(peerId, 'Исключён за непройденную капчу', 0, userId);
    return 'kicked';
  }
  return 'wrong';
}

export async function tickCaptcha() {
  const now = Date.now();
  for (const [key, c] of pending) {
    if (now <= c.expires) continue;
    pending.delete(key);
    try {
      await api.sendMessage(c.peerId, `${api.mention(c.userId, 'Участник')} не прошёл проверку - исключён.`);
      await api.kickUser(c.peerId, c.userId);
      await modLog(c.peerId, 'Исключён за непройденную капчу', 0, c.userId);
    } catch (e) {
      console.error('[CAPTCHA]', e.message);
    }
  }
}
