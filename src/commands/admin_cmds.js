import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl, splitTarget } from '../core/cmdChecker.js';
import { formatDate, addDays } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { config } from '../../config.js';

function canUsePool(ctx, peer, minPriority = 60) {
  if (config.owners.includes(ctx.msg.FromId)) return true;
  const pool = peer.in_pool ? db.pool(peer.in_pool) : null;
  if (pool && pool.owner_id === ctx.msg.FromId) return true;
  return db.member(ctx.msg.PeerId, ctx.msg.FromId).priority >= minPriority;
}

function parseRole(peerId, arg) {
  if (!arg) return -1;
  if (/^\d+$/.test(arg)) return parseInt(arg);
  const roles = db.allRoles(peerId);
  const found = roles.find(r => r.name.toLowerCase() === arg.toLowerCase());
  if (found) return found.priority;
  const low = arg.toLowerCase().replace(/\s/g, '');
  if (['helper','хелпер','помощник','help'].includes(low)) return 20;
  if (['moder','модер','модератор','moderator'].includes(low)) return 40;
  if (['admin','админ','администратор','administrator'].includes(low)) return 60;
  if (['gadmin','glavadmin','гадмин','spec','lead'].includes(low)) return 80;
  return -1;
}

const cmds = {
  async gsetrole(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gsetrole'))) return false;
    const { targetId, targetStr, rest: roleArr } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target || !roleArr.length) return ctx.reply(CommandsHelp.gsetrole);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 60);

    const role = roleArr.join(' ');
    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 60) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm) continue;
      const targetPr = parseRole(p.peer_id, role);
      if (targetPr < 0 || targetPr > 100) { if (p.peer_id === ctx.msg.PeerId) await ctx.reply('Роль не найдена.'); continue; }
      if (!privileged && user.priority <= targetPr) { if (p.peer_id === ctx.msg.PeerId) await ctx.reply('Нельзя выдавать роль выше вашей.'); continue; }
      if (!privileged && user.priority <= tm.priority) { if (p.peer_id === ctx.msg.PeerId) await ctx.reply('Нельзя менять роль выше вашей.'); continue; }

      const oldName = db.roleName(p.peer_id, tm.priority);
      const newName = db.roleName(p.peer_id, targetPr);
      db.setPriority(p.peer_id, target, targetPr);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      const text = tm.priority !== 0
        ? `${nick} получил новую роль.<br>Название: ${newName}<br>Выдал: ${adminNick}<br>Предыдущая роль: ${oldName}`
        : `${nick} получил новую роль.<br>Название: ${newName}<br>Выдал: ${adminNick}`;
      await api.sendMessage(p.peer_id, text);
    }
    if (!updated) await ctx.reply('Не удалось изменить роль ни в одной беседе объединения.');
    return true;
  },

  async ghelper(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'ghelper'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.ghelper);
    const target = Number(targetStr);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 60);

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 60) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || (!privileged && user.priority <= tm.priority) || tm.priority >= 20) continue;
      db.setPriority(p.peer_id, target, 20);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `${nick} получил права помощника.<br>Выдал: ${adminNick}`);
    }
    if (!updated) await ctx.reply('Не удалось выдать роль ни в одной беседе объединения.');
    return true;
  },

  async gmoder(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gmoder'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gmoder);
    const target = Number(targetStr);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 60);

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 60) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || (!privileged && user.priority <= tm.priority) || tm.priority >= 40) continue;
      db.setPriority(p.peer_id, target, 40);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `${nick} получил права модератора.<br>Выдал: ${adminNick}`);
    }
    if (!updated) await ctx.reply('Не удалось выдать роль ни в одной беседе объединения.');
    return true;
  },

  async addmoder(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'addmoder'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.addmoder);
    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    if (user.priority <= tm.priority) return ctx.reply('Нельзя менять роль выше вашей.');
    if (tm.priority >= 40) return ctx.reply(nickUrl(ctx.msg.PeerId, target) + ' уже имеет роль 40+.');
    const oldName = db.roleName(ctx.msg.PeerId, tm.priority);
    db.setPriority(ctx.msg.PeerId, target, 40);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'выдал роль', '40');
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const text = tm.priority !== 0
      ? `${nick} получил права модератора.<br>Выдал: ${adminNick}<br>Предыдущая: ${oldName}`
      : `${nick} получил права модератора.<br>Выдал: ${adminNick}`;
    const kb = api.keyboard([[{ label: 'Снять', command: `rr id${target}`, color: 'negative' }]]);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async gban(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gban'))) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.gban);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 60);

    let days = 0, reason = 'не указана.';
    if (rest.length) {
      if (/^\d+$/.test(rest[0])) {
        days = parseInt(rest[0]);
        if (days >= 365) days = 0;
        reason = rest.slice(1).join(' ') || 'не указана.';
      } else {
        reason = rest.join(' ');
      }
    }
    const until = days > 0 ? addDays(days) : null;
    const banText = until ? 'до ' + formatDate(until) : 'перманентно';

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 60) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || (!privileged && user.priority <= tm.priority)) continue;
      if (db.getBan(p.peer_id, target)) continue;
      await api.kickUser(p.peer_id, target);
      db.addBan(p.peer_id, target, ctx.msg.FromId, reason, until);
      db.setPriority(p.peer_id, target, 0);
      db.clearWarns(p.peer_id, target);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `⛔ ${nick} получил блокировку.<br><br>Причина: ${reason}<br>Срок блокировки: ${banText}<br>Заблокировал: ${adminNick}`);
    }
    if (!updated) await ctx.reply('Не удалось заблокировать пользователя ни в одной беседе объединения.');
    return true;
  },

  async gunban(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gunban'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gunban);
    const target = Number(targetStr);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 60);
    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 60) continue;
      if (!db.getBan(p.peer_id, target)) continue;
      db.removeBan(p.peer_id, target);
      updated++;
      await api.sendMessage(p.peer_id, `♻ ${nickUrl(p.peer_id, target)} был разблокирован.<br>Разблокировал: ${nickUrl(p.peer_id, ctx.msg.FromId)}`);
    }
    if (!updated) await ctx.reply('Пользователь не заблокирован ни в одной беседе объединения.');
    return true;
  },

  async delete(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'delete'))) return false;
    if (!ctx.msg.ReplyMessage) return ctx.reply('Перешлите сообщение для удаления.');
    await api.deleteMessage(ctx.msg.PeerId, ctx.msg.ReplyMessage.conversation_message_id);
    await api.deleteMessage(ctx.msg.PeerId, ctx.msg.ConversationMessageId);
    return true;
  },

  async gm(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gm'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gm);
    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);

    if (tm.gamemode) {
      if (user.priority <= tm.priority) return ctx.reply('Нельзя снять иммунитет с роли выше вашей.');
      const wasAdmin = nickUrl(ctx.msg.PeerId, tm.gamemode_by);
      db.setGamemode(ctx.msg.PeerId, target, 0, 0);
      await ctx.reply(`${nickUrl(ctx.msg.PeerId, target)} лишился иммунитета.<br>Снял: ${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)}<br>Выдавал: ${wasAdmin}`);
    } else {
      if (user.priority <= tm.priority) return ctx.reply('Нельзя выдать иммунитет роли выше вашей.');
      const roleName = db.roleName(ctx.msg.PeerId, user.priority);
      db.setGamemode(ctx.msg.PeerId, target, user.priority, ctx.msg.FromId);
      const kb = api.keyboard([[{ label: 'Отменить', command: `gm ${target < 0 ? 'club' + String(target).slice(1) : 'id' + target}`, color: 'negative' }]]);
      await ctx.reply(
        `${nickUrl(ctx.msg.PeerId, target)} получил иммунитет.<br>Выдал: ${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)}<br>Роль, необходимая: ${roleName} и выше.`,
        { keyboard: kb }
      );
    }
    return true;
  },

  async gms(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'gms'))) return false;
    const gms = db.gamemodesList(ctx.msg.PeerId);
    if (!gms.length) return ctx.reply('Нет пользователей с иммунитетом.');
    let text = 'Список пользователей с иммунитетом:<br><br>';
    for (let i = 0; i < gms.length; i++) {
      const g = gms[i];
      const names = await api.getNames([g.user_id, g.gamemode_by]);
      text += `${i + 1}. ${api.mention(g.user_id, names[g.user_id] || 'Пользователь')} (${g.gamemode} приоритет), выдал: ${api.mention(g.gamemode_by, names[g.gamemode_by] || 'Пользователь')}.<br>`;
    }
    await ctx.reply(text);
    return true;
  },

  async filters(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'filters'))) return false;
    const list = db.all(`SELECT * FROM custom_cmds WHERE peer_id = @p AND command LIKE 'filter_%'`, { p: ctx.msg.PeerId });
    if (!list.length) return ctx.reply('Нет запрещённых фраз.<br><br>/filteradd');
    let text = 'Список запрещённых фраз:<br>';
    list.forEach((w, i) => {
      const typeAct = w.target_cmd === '1' ? 'удалять' : w.target_cmd === '2' ? 'исключать' : 'предупреждать';
      text += `${i + 1}. '${w.command.replace('filter_', '')}' - ${typeAct}<br>`;
    });
    text += `<br>Всего: ${list.length}<br>/filteredit [фраза]<br>/filterdel [фраза]`;
    await ctx.reply(text);
    return true;
  },

  async filteradd(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'filteradd'))) return false;
    const word = ctx.args.join(' ');
    if (!word) return ctx.reply('Использование: /filteradd [слово]');
    const exists = db.get(`SELECT * FROM custom_cmds WHERE peer_id = @p AND command = @c`, { p: ctx.msg.PeerId, c: 'filter_' + word.toLowerCase() });
    if (exists) return ctx.reply('Уже есть. /filters');
    db.customCmdAdd(ctx.msg.PeerId, 'filter_' + word.toLowerCase(), '', '1', 'filter');
    await ctx.reply('Слово добавлено. /filteredit [фраза]');
    return true;
  },

  async filterdel(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'filterdel'))) return false;
    const word = ctx.args.join(' ').toLowerCase();
    if (!word) return ctx.reply('Использование: /filterdel [слово]');
    db.exec(`DELETE FROM custom_cmds WHERE peer_id = @p AND command = @c`, { p: ctx.msg.PeerId, c: 'filter_' + word });
    await ctx.reply('Фраза удалена.');
    return true;
  },

  async filteredit(ctx) {
    if (!(await commandsCheck(ctx.msg, 60, 'filteredit'))) return false;
    const word = ctx.args.join(' ').toLowerCase();
    if (!word) return ctx.reply('Использование: /filteredit [слово]');
    const exists = db.get(`SELECT * FROM custom_cmds WHERE peer_id = @p AND command = @c`, { p: ctx.msg.PeerId, c: 'filter_' + word });
    if (!exists) return ctx.reply('Слово не найдено. /filters');
    const cur = exists.target_cmd === '1' ? '2' : exists.target_cmd === '2' ? '3' : '1';
    const names = { '1': 'удалять сообщения', '2': 'исключать пользователя', '3': 'выдавать предупреждение' };
    db.exec(`UPDATE custom_cmds SET target_cmd = @t WHERE peer_id = @p AND command = @c`,
      { p: ctx.msg.PeerId, c: 'filter_' + word, t: cur });
    await ctx.reply('Новое действие: ' + names[cur]);
    return true;
  },
};

export async function handle(ctx) {
  if (cmds[ctx.command]) {
    await cmds[ctx.command](ctx);
    return true;
  }
  return false;
}