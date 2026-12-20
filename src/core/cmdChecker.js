import { db } from '../db/database.js';
import { userMention, resolveId } from '../vk/api.js';
import { sendMessage } from '../vk/api.js';
import { config } from '../../config.js';

// Проверка прав пользователя на команду
export async function commandsCheck(msg, priorityCmd, command, answer = true) {
  if (config.owners.includes(msg.FromId)) return true;
  const m = db.member(msg.PeerId, msg.FromId);
  const priorityUser = m.priority;

  const rule = db.cmdRule(msg.PeerId, command);
  const requiredPr = rule ? rule.priority : priorityCmd;

  if (priorityUser >= requiredPr) return true;

  if (answer) {
    const roleNeeded = db.roleName(msg.PeerId, requiredPr);
    const roleUser = db.roleName(msg.PeerId, priorityUser);
    const vas = msg.FromId <= 0 ? `[club${String(msg.FromId).slice(1)}|Вас]` : `[id${msg.FromId}|Вас]`;
    await sendMessage(msg.PeerId,
      `🤖 У ${vas} недостаточно высокий приоритет для использования этой команды.<br>` +
      `Необходимая роль: '${roleNeeded}' (№${requiredPr}), ваша роль: '${roleUser}' (№${priorityUser}).`
    );
  }
  return false;
}

// Разделение аргументов на цель и остаток с учётом reply
export function splitTarget(msg, args) {
  if (msg.ReplyMessage?.from_id) {
    return { targetId: msg.ReplyMessage.from_id, targetStr: null, rest: args };
  }
  const [targetStr, ...rest] = args;
  return { targetId: 0, targetStr, rest };
}

// Получение аргументов с типами
// types: ['id', 'int', 'text']
export async function getArguments(msg, types, useReply = true) {
  const text = msg.Text || '';
  const parts = text.split(/\s+/);
  const args = [];

  let offset = 0;
  for (let i = 0; i < types.length; i++) {
    const type = types[i];

    if (type === 'id') {
      // Сначала reply
      if (useReply && msg.ReplyMessage?.from_id && msg.ReplyMessage.from_id !== 0) {
        args[i] = msg.ReplyMessage.from_id;
        offset--;
      } else if (parts.length >= offset + 2) {
        const id = await resolveId(parts[offset + 1]);
        args[i] = id ? String(id) : null;
      } else {
        args[i] = null;
      }
    } else if (type === 'int') {
      if (parts.length >= offset + 2) {
        const n = parseInt(parts[offset + 1].trim());
        args[i] = isNaN(n) ? null : String(n);
      } else {
        args[i] = null;
      }
    } else if (type === 'text') {
      const pos = offset + 1;
      if (pos < parts.length) {
        args[i] = parts.slice(pos).join(' ').trim();
      } else {
        args[i] = null;
      }
    }
    offset++;
  }
  return args;
}

// Получить ник с URL
export function nickUrl(peerId, userId) {
  const m = db.member(peerId, userId);
  if (!m) {
    if (userId < 0) return `[club${String(userId).slice(1)}|Сообщество]`;
    return `[id${userId}|Пользователь]`;
  }
  if (m.nick) {
    if (userId < 0) return `[club${String(userId).slice(1)}|${m.nick}]`;
    return `[id${userId}|${m.nick}]`;
  }
  const role = db.roleName(peerId, m.priority);
  if (userId < 0) return `[club${String(userId).slice(1)}|Сообщество]`;
  return `[id${userId}|${role}]`;
}