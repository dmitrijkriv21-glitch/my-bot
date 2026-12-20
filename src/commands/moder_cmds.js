import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl, splitTarget } from '../core/cmdChecker.js';
import { addDays, formatDate, nowStr, paginate, emojiClear } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { modLog } from '../core/modlog.js';
import { config } from '../../config.js';

function canUsePool(ctx, peer, minPriority = 40) {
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
  if (/^(помощник|хелпер|help|helper)$/.test(low)) return 20;
  if (/^(модер|модератор|moder|moderator)$/.test(low)) return 40;
  if (/^(админ|администратор|admin|administrator)$/.test(low)) return 60;
  if (/^(главныйадмин|главныйадминистратор|глав.|глав|glavadmin|lead|spec)$/.test(low)) return 80;
  if (/^(владелец|owner)$/.test(low)) return 100;
  return -1;
}

const cmds = {
  async ban(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'ban'))) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.ban);

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId) {
      return ctx.reply('Вы не можете заблокировать участника, роль которого выше или равна вашей.');
    }

    if (db.getBan(ctx.msg.PeerId, target)) {
      return ctx.reply('⛔ ' + nickUrl(ctx.msg.PeerId, target) + ' уже находится в списке заблокированных.');
    }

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

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);

    await api.kickUser(ctx.msg.PeerId, target);
    db.addBan(ctx.msg.PeerId, target, ctx.msg.FromId, reason, until);
    db.setPriority(ctx.msg.PeerId, target, 0);
    db.clearWarns(ctx.msg.PeerId, target);
    db.log(ctx.msg.PeerId, 8, ctx.msg.FromId, target, 'заблокировал', reason, banText);
    await modLog(ctx.msg.PeerId, 'Блокировка (бан)', ctx.msg.FromId, target, `Срок: ${banText}. Причина: ${reason}`);

    const kb = api.keyboard([[{ label: 'Отмена', command: `unban id${target}`, color: 'negative' }]]);
    await ctx.reply(
      `⛔ ${nick} получил блокировку.<br><br>Причина: ${reason}<br>Срок блокировки: ${banText}<br>Заблокировал: ${adminNick}`,
      { keyboard: kb }
    );
    return true;
  },

  async unban(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'unban'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.unban);

    const target = Number(targetStr);
    if (!db.getBan(ctx.msg.PeerId, target)) {
      return ctx.reply(nickUrl(ctx.msg.PeerId, target) + ' не находится в списке заблокированных.');
    }
    db.removeBan(ctx.msg.PeerId, target);
    db.log(ctx.msg.PeerId, 9, ctx.msg.FromId, target, 'разблокировал');
    await modLog(ctx.msg.PeerId, 'Разблокировка', ctx.msg.FromId, target);
    await ctx.reply(`♻ ${nickUrl(ctx.msg.PeerId, target)} был разблокирован.<br>Разблокировал: ${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)}`);
    return true;
  },

  async banlist(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'banlist'))) return false;
    const page = Math.max(1, parseInt(ctx.args[0]) || 1);
    const list = db.banList(ctx.msg.PeerId);
    if (!list.length) return ctx.reply('Заблокированных пользователей в этой беседе не найдено.');

    const { items, total } = paginate(list, page, 25);
    const names = await api.getNames(items.map(b => b.user_id));

    let text = 'Список заблокированных пользователей:<br>';
    items.forEach((b, i) => {
      text += `${(page - 1) * 25 + i + 1}. ${api.mention(b.user_id, names[b.user_id] || 'Пользователь')}<br>`;
    });
    text += `<br>Страница: ${page}<br>Всего страниц: ${total}`;
    const nav = [];
    if (page > 1) nav.push({ label: '◀ Назад', command: `banlist ${page - 1}`, color: 'secondary' });
    if (page < total) nav.push({ label: 'Вперёд ▶', command: `banlist ${page + 1}`, color: 'secondary' });
    await ctx.reply(text, nav.length ? { keyboard: api.keyboard([nav]) } : {});
    return true;
  },

  async addhelper(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'addhelper'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.addhelper);

    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    if (user.priority <= tm.priority) return ctx.reply('Вы не можете изменять группу человека, роль которого выше или равна вашей.');
    if (tm.priority >= 20) return ctx.reply(nickUrl(ctx.msg.PeerId, target) + ' уже имеет роль с таким же, либо высшим приоритетом.');

    const oldName = db.roleName(ctx.msg.PeerId, tm.priority);
    db.setPriority(ctx.msg.PeerId, target, 20);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'выдал роль', '20');

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const text = tm.priority !== 0
      ? `${nick} получил права помощника.<br>Выдал: ${adminNick}<br>Предыдущая роль: ${oldName}`
      : `${nick} получил права помощника.<br>Выдал: ${adminNick}`;

    const kb = api.keyboard([[{ label: 'Снять', command: `rr id${target}`, color: 'negative' }]]);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async setrole(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'setrole'))) return false;
    const { targetId, targetStr, rest: roleArr } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.setrole);

    const role = roleArr.join(' ');
    if (!role) return ctx.reply(CommandsHelp.setrole);

    const targetPr = parseRole(ctx.msg.PeerId, role);
    if (targetPr < 0 || targetPr > 100) return ctx.reply('К сожалению, роль с таким приоритетом/названием не найдена.<br>Список доступных ролей: /roles');

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);

    if (user.priority <= targetPr && peer.owner !== ctx.msg.FromId) return ctx.reply('Вы не можете выдавать роль, приоритет которой выше или равен вашему.');
    if (target === ctx.msg.FromId) return ctx.reply('Вы не можете выдавать роль себе.');
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId) return ctx.reply('Вы не можете изменять группу человека, роль которого выше или равна вашей.');
    if (tm.priority === targetPr) return ctx.reply(nickUrl(ctx.msg.PeerId, target) + ' уже имеет данную роль.');

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const oldName = db.roleName(ctx.msg.PeerId, tm.priority);
    const newName = db.roleName(ctx.msg.PeerId, targetPr);

    let text = tm.priority !== 0
      ? `${nick} получил новую роль.<br>Название: ${newName}<br>Выдал: ${adminNick}<br>Предыдущая роль: ${oldName}`
      : `${nick} получил новую роль.<br>Название: ${newName}<br>Выдал: ${adminNick}`;

    db.setPriority(ctx.msg.PeerId, target, targetPr);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'выдал роль', String(targetPr));
    await modLog(ctx.msg.PeerId, 'Выдача роли', ctx.msg.FromId, target, `${newName} (${targetPr})`);

    const kb = api.keyboard([[{ label: 'Снять', command: `rr id${target}`, color: 'negative' }]]);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async removerole(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'removerole'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.removerole);

    const target = Number(targetStr);
    if (target === ctx.msg.FromId) return ctx.reply('Нельзя снимать с себя роль.');

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);

    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId) {
      return ctx.reply('Вы не можете изменять группу человека, роль которого выше или равна вашей.');
    }

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);

    if (tm.priority === 0) return ctx.reply(nick + ' уже имеет права пользователя.');

    const oldName = db.roleName(ctx.msg.PeerId, tm.priority);
    db.setPriority(ctx.msg.PeerId, target, 0);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'снял роль', String(tm.priority));
    await modLog(ctx.msg.PeerId, 'Снятие роли', ctx.msg.FromId, target, oldName);
    await ctx.reply(`${nick} теперь обычный пользователь.<br>Роль снял: ${adminNick}<br>Предыдущая роль: ${oldName}`);
    return true;
  },

  async gremoverole(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'gremoverole'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gremoverole);

    const target = Number(targetStr);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) {
      return ctx.reply('Беседа не состоит в объединении. Используйте /addunity для включения конференции в объединение.');
    }
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не состоит в объединении.');
    const privileged = canUsePool(ctx, peer, 40);
    let updated = 0;

    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 40) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || tm.priority === 0) continue;
      if (!privileged && user.priority <= tm.priority) {
        if (p.peer_id === ctx.msg.PeerId) await ctx.reply('Вы не можете снять роль пользователю, приоритет которого выше или равен вашему.');
        continue;
      }
      db.setPriority(p.peer_id, target, 0);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `${nick} теперь обычный пользователь.<br>Роль снял: ${adminNick}`);
    }
    if (!updated) await ctx.reply('Не удалось снять роль ни в одной беседе объединения.');
    return true;
  },

  async roles(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'roles'))) return false;
    const custom = db.allRoles(ctx.msg.PeerId);
    const base = [
      { pr: 0, name: 'Пользователь' },
      { pr: 20, name: 'Помощник' },
      { pr: 40, name: 'Модератор' },
      { pr: 60, name: 'Администратор' },
      { pr: 80, name: 'Главный Администратор' },
      { pr: 100, name: 'Владелец' },
    ];
    const map = new Map(base.map(b => [b.pr, b.name]));
    custom.forEach(r => map.set(r.priority, r.name));
    const sorted = [...map.entries()].sort((a, b) => a[0] - b[0]);

    let text = 'Список доступных ролей (в скобках указан приоритет):<br><br>';
    sorted.forEach(([pr, name], i) => {
      text += `${i + 1}. '${name}' (${pr})<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async silence(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'silence'))) return false;
    const peer = db.peer(ctx.msg.PeerId);

    if (peer.silence) {
      db.setPeer(ctx.msg.PeerId, { silence: 0 });
      return ctx.reply('Режим тишины был отключен. Обычным пользователям теперь можно писать в чат.');
    }

    const mode = ctx.args[0];
    if (mode !== 'kick' && mode !== 'delete' && mode !== 'del') {
      const kb = api.keyboard([[{ label: 'Исключать', command: 'silence kick', color: 'negative' }, { label: 'Удалять', command: 'silence delete', color: 'positive' }]]);
      return ctx.reply('Выберите, удалять пользователя или удалять сообщения при нарушении режима тишины.', { keyboard: kb });
    }

    const s = (mode === 'kick') ? 1 : 2;
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const msg = s === 1
      ? `☠ ${adminNick} включил режим тишины.<br><br>Обычные участники будут исключены при отправке сообщений в чат!`
      : `☠ ${adminNick} включил режим тишины.<br><br>Сообщения обычных пользователей будут удалены при отправке!`;

    db.setPeer(ctx.msg.PeerId, { silence: s });
    await modLog(ctx.msg.PeerId, 'Режим тишины включён', ctx.msg.FromId, 0, s === 1 ? 'Исключать' : 'Удалять сообщения');
    await ctx.reply(msg);
    return true;
  },

  async getbynick(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'getbynick'))) return false;
    const search = ctx.args.join(' ');
    if (!search) return ctx.reply(CommandsHelp.getbynick);

    const nicks = db.nicksList(ctx.msg.PeerId);
    const query = emojiClear(search).toLowerCase().replace(/\s/g, '');
    if (!query) return ctx.reply('Пользователи с похожими никнеймами не найдены.');
    const found = nicks.filter(n => {
      const n2 = emojiClear(n.nick).toLowerCase().replace(/\s/g, '');
      return n2 && (n2.includes(query) || query.includes(n2));
    });

    if (!found.length) return ctx.reply('Пользователи с похожими никнеймами не найдены.');

    const names = await api.getNames(found.map(n => n.user_id));
    let text = 'Список пользователей с похожими никнеймами:<br><br>';
    found.forEach((n, i) => {
      text += `${i + 1}. ${api.mention(n.user_id, names[n.user_id] || n.user_id)} - ${n.nick}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async gkick(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'gkick'))) return false;
    const { targetId, targetStr, rest: reasonArr } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.gkick);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не состоит в объединении. Используйте /addunity для включения конференции в объединение.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не состоит в объединении.');
    const privileged = canUsePool(ctx, peer, 40);

    const reason = reasonArr.join(' ') || 'не указана';
    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 40) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm) continue;
      if (!privileged && user.priority <= tm.priority) continue;

      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      const res = await api.kickUser(p.peer_id, target);
      if (res === null) {
        if (p.peer_id === ctx.msg.PeerId) await ctx.reply('Указанный пользователь отсутствует в конференции, либо имеет права администратора.');
        continue;
      }
      db.setPriority(p.peer_id, target, 0);
      updated++;
      await api.sendMessage(p.peer_id, `${nick} был исключён из конференции.<br><br>Исключил: ${adminNick}<br>Причина: ${reason}`);
      db.log(p.peer_id, 3, ctx.msg.FromId, target, 'исключил (пулл)', reason);
    }
    if (!updated) await ctx.reply('Не удалось исключить пользователя ни в одной беседе объединения.');
    return true;
  },

  async gzov(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'gzov'))) return false;
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.set_mentions === 0) return ctx.reply('Упоминания (уведомления) отключены в настройках беседы.');
    if (peer.in_pool === 0) return ctx.reply('Беседа не состоит в объединении.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не состоит в объединении.');

    const reason = ctx.args.join(' ') || 'Причина не указана.';
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const res = await api.getConversationMembers(p.peer_id);
      if (!res) continue;
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      let msg = `🔊 Вы были вызваны ${adminNick} беседы.<br><br>Причина: ${reason}<br><br>`;
      for (const item of res.items) {
        if (item.member_id > 0) {
          const mem = db.member(p.peer_id, item.member_id);
          if (!mem.no_mention) msg += `[id${item.member_id}|&#8300;]`;
        }
      }
      await api.sendMessage(p.peer_id, msg);
    }
    return true;
  },

  async gsnick(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'gsnick'))) return false;
    const { targetId, targetStr, rest: nickArr } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    const nick = nickArr.join(' ');
    if (!target || !nick) return ctx.reply(CommandsHelp.gsnick);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не состоит в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не состоит в объединении.');

    const privileged = canUsePool(ctx, peer, 40);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 40) continue;
      db.setNick(p.peer_id, target, nick);
      updated++;
      const tn = nickUrl(p.peer_id, target);
      await api.sendMessage(p.peer_id, `${adminNick} установил никнейм для ${tn}: ${nick}`);
    }
    if (!updated) await ctx.reply('Не удалось установить никнейм ни в одной беседе объединения.');
    return true;
  },

  async grnick(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'grnick'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.grnick);
    const target = Number(targetStr);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не состоит в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не состоит в объединении.');

    const privileged = canUsePool(ctx, peer, 40);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 40) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || !tm.nick) continue;
      db.setNick(p.peer_id, target, null);
      updated++;
      const tn = nickUrl(p.peer_id, target);
      await api.sendMessage(p.peer_id, `${adminNick} удалил никнейм ${tn}.`);
    }
    if (!updated) await ctx.reply('Никнейм не найден ни в одной беседе объединения.');
    return true;
  },

  async checkpublic(ctx) {
    if (!(await commandsCheck(ctx.msg, 40, 'checkpublic'))) return false;
    const mode = ctx.args[0];
    if (mode !== 'watch' && mode !== 'kick') return ctx.reply(CommandsHelp.checkpublic);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.group_id === 0) return ctx.reply('Проверка на вступление в паблик не установлена.');

    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка получения данных.');

    const ids = res.items.filter(i => i.member_id > 0).map(i => i.member_id);
    const notMembers = [];
    let failed = false;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const check = await api.call('groups.isMember', {
        group_id: peer.group_id,
        user_ids: chunk.join(',')
      });
      if (!check) { failed = true; continue; }
      for (const m of check) if (m.member === 0) notMembers.push(m.user_id);
    }
    if (failed) return ctx.reply('Ошибка проверки подписки на сообщество. Попробуйте позднее.');

    if (!notMembers.length) return ctx.reply('Все пользователи в беседе подписаны на необходимое сообщество.');

    if (mode === 'watch') {
      const names = await api.getNames(notMembers);
      let text = `Список пользователей, не состоящих в [club${peer.group_id}|группе]:<br>`;
      notMembers.forEach((id, i) => {
        text += `${i + 1}. ${api.mention(id, names[id] || id)}<br>`;
      });
      await ctx.reply(text);
    } else {
      await ctx.reply(`Исключение пользователей, не состоящих в [club${peer.group_id}|группе]..`);
      for (const id of notMembers) {
        await api.kickUser(ctx.msg.PeerId, id);
      }
    }
    return true;
  }
};

export async function handle(ctx) {
  if (cmds[ctx.command]) {
    await cmds[ctx.command](ctx);
    return true;
  }
  return false;
}