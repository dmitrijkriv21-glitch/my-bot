import { db } from '../db/database.js';
import { config } from '../../config.js';
import { emojiCount, extractDomain, addMinutes } from './utils.js';
import { mat } from '../data/mat.js';
import { cache } from './cache.js';
import { modLog } from './modlog.js';

export function containsMat(text) {
  if (!text) return false;
  const clean = text.toLowerCase().replace(/\s/g, '');
  return mat.some(w => clean.includes(w));
}

export function containsBadLink(text, peerId) {
  if (!text) return false;
  const re = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
  const matches = text.match(re);
  if (!matches) return false;
  const whitelist = ['vk.com', 'vk.ru', 'vk.me', 'userapi.com', 'vk.cc', 'vkvideo.ru', 'grandmanager.space'];
  const dbWhitelist = db.whitelistGet(peerId).map(w => w.domain);
  for (const m of matches) {
    const domain = extractDomain(m);
    if (!domain) continue;
    const isWhite = whitelist.some(w => domain === w || domain.endsWith('.' + w)) || dbWhitelist.some(w => domain === w);
    if (!isWhite) return true;
  }
  return false;
}

export function tooManyEmojis(text, limit = 250) {
  return emojiCount(text) >= limit;
}

export function hasNsfwSticker(attachments) {
  if (!attachments) return false;
  for (const a of attachments) {
    if (a.type === 'sticker') {
      const nsfwPacks = [13819, 13820, 50805, 50806, 13751];
      if (nsfwPacks.includes(a.sticker?.product_id)) return true;
    }
  }
  return false;
}

// Levenshtein для антифлуда по содержанию
function levenshtein(a, b) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (!la) return lb;
  if (!lb) return la;
  const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[la][lb];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length);
  if (!max) return 1;
  return 1 - levenshtein(a, b) / max;
}

// Проверка кастомных фраз (из /filteradd)
function checkCustomFilters(text, peerId, member, api, msg) {
  const words = db.all(`SELECT * FROM custom_cmds WHERE peer_id = @p AND command LIKE 'filter_%'`, { p: peerId });
  if (!words.length) return null;
  const lower = (text || '').toLowerCase().replace(/\s/g, '');
  for (const w of words) {
    const phrase = w.command.replace('filter_', '').replace(/\s/g, '');
    if (!phrase) continue;
    if (lower.includes(phrase)) {
      return w;
    }
  }
  return null;
}

async function checkAntiFlood(msg, member, peer, api) {
  if (member.priority > 0) return true;
  const key = `af_content_${msg.FromId}`;
  const prev = cache.get(key) || { text: '', count: 0, ts: 0 };
  const now = Date.now();
  const current = (msg.Text || '').toLowerCase().slice(0, 500);

  if (now - prev.ts < 10_000 && prev.text && similarity(prev.text, current) >= 0.8) {
    prev.count++;
  } else {
    prev.count = 1;
    prev.text = current;
  }
  prev.ts = now;
  cache.set(key, prev, 1);

  if (prev.count >= 4) {
    cache.delete(key);
    if (peer.set_action_activity === 1) {
      const kick = await api.kickUser(msg.PeerId, msg.FromId);
      const urls = await api.getNames([msg.FromId]);
      if (kick === null) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} должен быть исключён за подозрительную активность, но имеет права администратора.`
        );
      } else {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён.<br>Причина: подозрительная активность (флуд).`
        );
      }
      await modLog(msg.PeerId, 'Исключение за флуд (антифлуд)', 0, msg.FromId);
      return false;
    } else if (peer.set_action_activity === 2) {
      const until = addMinutes(60);
      db.setMute(msg.PeerId, msg.FromId, until);
      await api.sendMessage(msg.PeerId,
        `${api.mention(msg.FromId, 'Пользователь')} получил блокировку чата на 1 час.<br>Причина: подозрительная активность.`
      );
      await modLog(msg.PeerId, 'Мут за флуд (антифлуд)', 0, msg.FromId);
      return false;
    }
  }
  return true;
}

export async function runFilters(msg, api) {
  const member = db.member(msg.PeerId, msg.FromId);
  if (member.priority >= 100) return true;

  const peer = db.peer(msg.PeerId);
  const text = msg.Text || '';

  // === Фото ===
  if (peer.set_kickphotos && msg.Attachments?.some(a => a.type === 'photo')) {
    if (peer.set_kickphotos === 2) {
      await api.kickUser(msg.PeerId, msg.FromId);
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      const urls = await api.getNames([msg.FromId]);
      await api.sendMessage(msg.PeerId, `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за фото.`);
    } else {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
    }
    await modLog(msg.PeerId, peer.set_kickphotos === 2 ? 'Исключение за фото' : 'Удаление фото', 0, msg.FromId);
    return false;
  }

  // === Посты ===
  if (peer.set_kickposts && msg.Attachments?.some(a => a.type === 'wall')) {
    if (peer.set_kickposts === 2) {
      await api.kickUser(msg.PeerId, msg.FromId);
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      const urls = await api.getNames([msg.FromId]);
      await api.sendMessage(msg.PeerId, `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за пост.`);
    } else {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
    }
    await modLog(msg.PeerId, peer.set_kickposts === 2 ? 'Исключение за пост' : 'Удаление поста', 0, msg.FromId);
    return false;
  }

  // === NSFW стикеры ===
  if (peer.set_kicknsfw && hasNsfwSticker(msg.Attachments)) {
    if (peer.set_kicknsfw === 2) {
      await api.kickUser(msg.PeerId, msg.FromId);
      const urls = await api.getNames([msg.FromId]);
      await api.sendMessage(msg.PeerId, `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за NSFW-стикер.`);
    } else {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      const urls = await api.getNames([msg.FromId]);
      await api.sendMessage(msg.PeerId, `Сообщение ${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователя')} удалено за NSFW-стикер.`);
    }
    await modLog(msg.PeerId, peer.set_kicknsfw === 2 ? 'Исключение за NSFW-стикер' : 'Удаление за NSFW-стикер', 0, msg.FromId);
    return false;
  }

  // === Ссылки ===
  if (peer.set_kicklinks && text && containsBadLink(text, msg.PeerId)) {
    const urls = await api.getNames([msg.FromId]);
    const btn = api.keyboard([[{ label: 'Посмотреть', command: `getdel ${msg.ConversationMessageId}`, color: 'negative' }]]);
    db.deletedMsgSave(msg.PeerId, msg.ConversationMessageId, msg.FromId, text);

    if (peer.set_kicklinks === 2) {
      const res = await api.kickUser(msg.PeerId, msg.FromId);
      if (res === null) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} отправил запрещённую ссылку, но не исключён - имеет права администратора.`,
          { keyboard: btn }
        );
        return false;
      }
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      await api.sendMessage(msg.PeerId,
        `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за ссылку.`,
        { keyboard: btn }
      );
    } else {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      await api.sendMessage(msg.PeerId,
        `Сообщение ${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователя')} удалено - ссылка на сторонний сайт.`,
        { keyboard: btn }
      );
    }
    await modLog(msg.PeerId, peer.set_kicklinks === 2 ? 'Исключение за ссылку' : 'Удаление за ссылку', 0, msg.FromId, text.slice(0, 300));
    return false;
  }

  // === Много эмодзи ===
  if (tooManyEmojis(text) && peer.set_action_activity) {
    if (peer.set_action_activity === 1) {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      const kick = await api.kickUser(msg.PeerId, msg.FromId);
      const urls = await api.getNames([msg.FromId]);
      if (kick === null) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} должен быть исключён за большое кол-во стикеров, но имеет права администратора.`
        );
      } else {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, 'Пользователь')} исключён.<br>Причина: большое количество стикеров.`
        );
      }
    } else if (peer.set_action_activity === 2) {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      const until = addMinutes(60);
      db.setMute(msg.PeerId, msg.FromId, until);
      await api.sendMessage(msg.PeerId,
        `${api.mention(msg.FromId, 'Пользователь')} получил блокировку чата на 1 час.<br>Причина: большое количество стикеров.`
      );
    }
    await modLog(msg.PeerId, 'Нарушение: много эмодзи/стикеров', 0, msg.FromId);
    return false;
  }

  // === Мат ===
  if (peer.set_kickobscen && text && containsMat(text)) {
    const urls = await api.getNames([msg.FromId]);
    const btn = api.keyboard([[{ label: 'Посмотреть', command: `getdel ${msg.ConversationMessageId}`, color: 'negative' }]]);
    db.deletedMsgSave(msg.PeerId, msg.ConversationMessageId, msg.FromId, text);

    if (peer.set_kickobscen === 2) {
      const kick = await api.kickUser(msg.PeerId, msg.FromId);
      if (kick === null) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} отправил мат, но не исключён - имеет права администратора.`,
          { keyboard: btn }
        );
        return false;
      }
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      await api.sendMessage(msg.PeerId,
        `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за мат.`,
        { keyboard: btn }
      );
    } else {
      await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
      await api.sendMessage(msg.PeerId,
        `Сообщение ${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователя')} удалено - мат.`,
        { keyboard: btn }
      );
    }
    await modLog(msg.PeerId, peer.set_kickobscen === 2 ? 'Исключение за мат' : 'Удаление за мат', 0, msg.FromId);
    return false;
  }

  // === Кастомные фразы (/filteradd) ===
  if (member.priority === 0) {
    const filterWord = checkCustomFilters(text, msg.PeerId, member, api, msg);
    if (filterWord) {
      db.deletedMsgSave(msg.PeerId, msg.ConversationMessageId, msg.FromId, text);
      const urls = await api.getNames([msg.FromId]);
      const btn = api.keyboard([[{ label: 'Посмотреть', command: `getdel ${msg.ConversationMessageId}`, color: 'negative' }]]);
      const type = filterWord.target_cmd;

      if (type === '2') {
        const res = await api.kickUser(msg.PeerId, msg.FromId);
        await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
        if (res === null) {
          await api.sendMessage(msg.PeerId,
            `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} отправил запрещённую фразу, но не исключён.`,
            { keyboard: btn }
          );
        } else {
          await api.sendMessage(msg.PeerId,
            `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за запрещённую фразу.`,
            { keyboard: btn }
          );
        }
      } else if (type === '3') {
        const tm = db.member(msg.PeerId, msg.FromId);
        const warns = tm.warns;
        db.addWarn(msg.PeerId, msg.FromId, -config.groupId, 'Запрещённая фраза');
        db.setWarns(msg.PeerId, msg.FromId, warns + 1);
        await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
        if (warns >= 2) {
          db.clearWarns(msg.PeerId, msg.FromId);
          const res = await api.kickUser(msg.PeerId, msg.FromId);
          db.setPriority(msg.PeerId, msg.FromId, 0);
          if (res === null) {
            await api.sendMessage(msg.PeerId,
              `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} получил предупреждение (3/3), но не исключён.`,
              { keyboard: btn }
            );
          } else {
            await api.sendMessage(msg.PeerId,
              `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} исключён за 3 предупреждения (запрещённая фраза).`,
              { keyboard: btn }
            );
          }
        } else {
          await api.sendMessage(msg.PeerId,
            `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} получил предупреждение (${warns + 1}/3). Причина: запрещённая фраза.`,
            { keyboard: btn }
          );
        }
      } else {
        await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
        await api.sendMessage(msg.PeerId,
          `Сообщение ${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователя')} удалено - запрещённая фраза.`,
          { keyboard: btn }
        );
      }
      await modLog(msg.PeerId, 'Запрещённая фраза', 0, msg.FromId);
      return false;
    }
  }

  // === Антифлуд по содержанию (Levenshtein) ===
  if (!(await checkAntiFlood(msg, member, peer, api))) return false;

  return true;
}