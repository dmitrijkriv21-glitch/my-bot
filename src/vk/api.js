import axios from 'axios';
import { config } from '../../config.js';

const API_VERSION = '5.199';
const http = axios.create({ baseURL: 'https://api.vk.com/method/', timeout: 30000 });

const SILENT_ERRORS = new Set([6, 9]);
const SILENT_METHODS = new Set(['messages.send', 'messages.sendMessageEventAnswer']);

export async function callRaw(method, params = {}) {
  try {
    const { access_token, ...rest } = params;
    const { data } = await http.post(method, new URLSearchParams({
      ...rest,
      access_token: access_token || config.token,
      v: API_VERSION
    }));
    return data;
  } catch (e) {
    return { error: { error_code: -1, error_msg: e.message } };
  }
}

export async function call(method, params = {}) {
  const data = await callRaw(method, params);
  if (data?.error) {
    const code = data.error.error_code;
    if (!SILENT_ERRORS.has(code) && !SILENT_METHODS.has(method)) {
      console.error(`[VK ${method}] ${data.error.error_msg}`);
    }
    return null;
  }
  return data?.response;
}

function buildReplyForward(peerId, replyTo) {
  if (!replyTo) return null;
  const id = Number(replyTo);
  if (!Number.isFinite(id) || id <= 0) return null;
  return JSON.stringify({
    peer_id: peerId,
    is_reply: 1,
    conversation_message_ids: [id]
  });
}

export async function sendMessage(peerId, text, opts = {}) {
  if (!text) text = '&#12288;';

  if (text.length > 4000) {
    const parts = [];
    const pieces = text.split('<br>');
    let cur = '';
    for (let p of pieces) {
      while (p.length > 3900) {
        if (cur) { parts.push(cur); cur = ''; }
        parts.push(p.slice(0, 3900));
        p = p.slice(3900);
      }
      if ((cur + p).length > 3900) {
        if (cur) parts.push(cur);
        cur = '';
      }
      cur += p + '<br>';
    }
    if (cur) parts.push(cur);
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      await sendMessage(peerId, parts[i], isLast ? opts : { ...opts, replyTo: 0 });
    }
    return;
  }

  const baseParams = {
    peer_id: peerId,
    message: text,
    random_id: Math.floor(Math.random() * 2e9),
    disable_mentions: opts.disable_mentions === false ? 0 : 1
  };
  if (opts.keyboard) baseParams.keyboard = opts.keyboard;
  if (opts.attachment) baseParams.attachment = opts.attachment;

  const forward = buildReplyForward(peerId, opts.replyTo);

  if (forward) {
    const paramsWith = { ...baseParams, forward };
    const resWith = await call('messages.send', paramsWith);
    if (resWith !== null) return resWith;
    baseParams.random_id = Math.floor(Math.random() * 2e9);
  }

  return await call('messages.send', baseParams);
}

export async function editMessage(peerId, cmid, text, opts = {}) {
  const params = {
    peer_id: peerId,
    cmid,
    message: text,
    disable_mentions: 1
  };
  if (opts.keyboard) params.keyboard = opts.keyboard;
  if (opts.attachment) params.attachment = opts.attachment;
  return call('messages.edit', params);
}

export async function kickUser(peerId, userId) {
  return call('messages.removeChatUser', {
    chat_id: peerId - config.chatId,
    user_id: userId
  });
}

export async function deleteMessage(peerId, cmid) {
  return call('messages.delete', {
    peer_id: peerId,
    cmids: cmid,
    delete_for_all: 1
  });
}

export async function pinMessage(peerId, cmid) {
  return call('messages.pin', {
    peer_id: peerId,
    conversation_message_id: cmid
  });
}

export async function unpinMessage(peerId) {
  return call('messages.unpin', { peer_id: peerId });
}

export async function getNames(ids) {
  const result = {};
  const unique = [...new Set(ids.filter(x => x && x > 0))];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const res = await call('users.get', { user_ids: chunk.join(',') });
    if (!res) continue;
    for (const u of res) result[u.id] = `${u.first_name} ${u.last_name}`;
  }
  return result;
}

export async function getUser(id) {
  if (id < 0) {
    const res = await call('groups.getById', { group_id: -id });
    const group = Array.isArray(res) ? res[0] : res?.groups?.[0];
    return group?.name || 'Сообщество';
  }
  const names = await getNames([id]);
  return names[id] || 'Пользователь';
}

export function mention(userId, text) {
  if (userId < 0) return `[club${String(userId).slice(1)}|${text}]`;
  return `[id${userId}|${text}]`;
}

export function userMention(userId) {
  if (userId < 0) return `[club${String(userId).slice(1)}|Сообщество]`;
  return `[id${userId}|Пользователь]`;
}

export async function resolveId(arg) {
  if (!arg) return null;
  arg = String(arg).trim();

  if (arg.startsWith('[')) {
    const m = arg.match(/\[(id|club|public)(-?\d+)/i);
    if (m) {
      const n = Math.abs(Number(m[2]));
      return m[1].toLowerCase() === 'id' ? n : -n;
    }
    return null;
  }

  const parseLocal = (name) => {
    const m = /^(id|club|public)(\d+)$/i.exec(name);
    if (!m) return null;
    return m[1].toLowerCase() === 'id' ? Number(m[2]) : -Number(m[2]);
  };

  const vk = arg.match(/vk\.(?:com|ru)\/([a-zA-Z0-9_.]+)/i);
  if (vk) {
    const local = parseLocal(vk[1]);
    if (local !== null) return local;
    const res = await call('utils.resolveScreenName', { screen_name: vk[1] });
    if (!res) return null;
    return res.type === 'group' ? -res.object_id : res.object_id;
  }

  if (/^-?\d+$/.test(arg)) return Number(arg);

  const local = parseLocal(arg);
  if (local !== null) return local;

  const res = await call('utils.resolveScreenName', { screen_name: arg });
  if (!res) return null;
  return res.type === 'group' ? -res.object_id : res.object_id;
}

export function keyboard(rows, opts = {}) {
  const buttons = rows.map(row => row.map(b => {
    const type = b.type || 'text';
    const action = { type, label: b.label };
    action.payload = typeof b.payload === 'string'
      ? b.payload
      : JSON.stringify(b.payload || { execute: b.command });
    return { action, color: b.color || 'secondary' };
  }));
  return JSON.stringify({
    one_time: opts.one_time || false,
    inline: opts.inline !== false,
    buttons
  });
}

export async function getConversationMembers(peerId) {
  return call('messages.getConversationMembers', { peer_id: peerId });
}

export async function isVkAdmin(peerId, userId) {
  const res = await getConversationMembers(peerId);
  if (!res) return false;
  const item = res.items.find(i => i.member_id === userId);
  return !!(item && (item.is_admin || item.is_owner));
}

export async function getInviteLink(peerId) {
  const res = await call('messages.getInviteLink', { peer_id: peerId });
  return res?.link || null;
}

export async function sendEventAnswer(eventId, userId, peerId, text) {
  if (!eventId || !userId || !peerId) return null;
  return call('messages.sendMessageEventAnswer', {
    event_id: String(eventId),
    user_id: Number(userId),
    peer_id: Number(peerId),
    event_data: JSON.stringify({ type: 'show_snackbar', text: String(text || 'Готово') })
  });
}

export async function getConversationsById(peerId) {
  const res = await call('messages.getConversationsById', { peer_ids: peerId });
  return res?.items?.[0] || null;
}