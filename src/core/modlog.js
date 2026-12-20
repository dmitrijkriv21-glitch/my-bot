import { db } from '../db/database.js';
import * as api from '../vk/api.js';

// Отправка записи в лог-канал беседы (если он настроен через /modlog)
export async function modLog(peerId, action, adminId = 0, targetId = 0, details = '') {
  try {
    if (!peerId) return;
    const peer = db.get(`SELECT log_peer FROM peers WHERE peer_id = @p`, { p: peerId });
    const logPeer = peer?.log_peer;
    if (!logPeer) return;
    const ids = [adminId, targetId].filter(x => x && x > 0);
    const names = ids.length ? await api.getNames(ids) : {};
    let text = `[Модлог] ${action}`;
    if (adminId) text += `<br>Модератор: ${api.mention(adminId, names[adminId] || 'Администратор')}`;
    if (targetId) text += `<br>Объект: ${api.mention(targetId, names[targetId] || 'Пользователь')}`;
    if (details) text += `<br>${details}`;
    await api.sendMessage(logPeer, text);
  } catch (e) {
    console.error('[MODLOG]', e.message);
  }
}
