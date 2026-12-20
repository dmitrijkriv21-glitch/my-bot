import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl } from '../core/cmdChecker.js';
import { CommandsHelp } from '../data/commandsList.js';
import { config } from '../../config.js';

function canUsePool(ctx, peer, minPriority = 80) {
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
  async pin(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'pin'))) return false;
    if (!ctx.msg.ReplyMessage?.conversation_message_id) return ctx.reply(CommandsHelp.pin);
    await api.pinMessage(ctx.msg.PeerId, ctx.msg.ReplyMessage.conversation_message_id);
    return true;
  },

  async unpin(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'unpin'))) return false;
    await api.unpinMessage(ctx.msg.PeerId);
    return true;
  },

  async addadmin(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'addadmin'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.addadmin);
    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    if (user.priority <= tm.priority)
      return ctx.reply('Вы не можете изменять группу человека, роль которого выше или равна вашей.');
    if (tm.priority >= 60)
      return ctx.reply(nickUrl(ctx.msg.PeerId, target) + ' уже имеет роль с большим или равным приоритетом.');

    const oldName = db.roleName(ctx.msg.PeerId, tm.priority);
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const text = tm.priority !== 0
      ? `${nick} получил права администратора.<br>Выдал: ${adminNick}<br>Предыдущая роль: ${oldName}`
      : `${nick} получил права администратора.<br>Выдал: ${adminNick}`;

    db.setPriority(ctx.msg.PeerId, target, 60);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'выдал роль', '60');
    const kb = api.keyboard([[{ label: 'Снять', command: `rr id${target}`, color: 'negative' }]]);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async gadmin(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'gadmin'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gadmin);
    const target = Number(targetStr);
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении. Используйте /addunity.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 80);

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 80) continue;
      const tm = db.member(p.peer_id, target);
      if (!tm || (!privileged && user.priority <= tm.priority) || tm.priority >= 60) continue;
      const oldName = db.roleName(p.peer_id, tm.priority);
      db.setPriority(p.peer_id, target, 60);
      updated++;
      const nick = nickUrl(p.peer_id, target);
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      const text = tm.priority !== 0
        ? `${nick} получил права администратора.<br>Выдал: ${adminNick}<br>Предыдущая роль: ${oldName}`
        : `${nick} получил права администратора.<br>Выдал: ${adminNick}`;
      await api.sendMessage(p.peer_id, text);
    }
    if (!updated) await ctx.reply('Не удалось выдать роль ни в одной беседе объединения.');
    return true;
  },

  async newrole(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'newrole'))) return false;
    const [prStr, ...nameArr] = ctx.args;
    const pr = parseInt(prStr);
    const name = nameArr.join(' ');
    if (!prStr || !name) return ctx.reply(CommandsHelp.newrole);
    if (isNaN(pr) || pr < 0 || pr > 100) return ctx.reply(CommandsHelp.newrole);

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (user.priority <= pr) return ctx.reply('Нельзя изменить роль, приоритет которой больше или равен вашему.');

    if (name.length >= 26 && !db.peerIsVip(ctx.msg.PeerId))
      return ctx.reply('Использовать больше 25 символов в ролях можно только в VIP беседах.');
    if (name.length >= 51) return ctx.reply('Использовать больше 50 символов в ролях нельзя.');

    const nick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    db.setRoleName(ctx.msg.PeerId, pr, name, ctx.msg.FromId);
    await ctx.reply(`${nick} изменил название роли с приоритетом ${pr}.<br><br>Новое название роли: ${name}`);
    return true;
  },

  async gnewrole(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'gnewrole'))) return false;
    const [prStr, ...nameArr] = ctx.args;
    const pr = parseInt(prStr);
    const name = nameArr.join(' ');
    if (!prStr || !name || isNaN(pr) || pr < 0 || pr > 100) return ctx.reply(CommandsHelp.gnewrole);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 80);

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 80) continue;
      if (!privileged && user.priority <= pr) continue;
      db.setRoleName(p.peer_id, pr, name, ctx.msg.FromId);
      updated++;
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `${adminNick} изменил название роли с приоритетом ${pr}.<br><br>Новое название роли: ${name}`);
    }
    if (!updated) await ctx.reply('Не удалось изменить роль ни в одной беседе объединения.');
    return true;
  },

  async deleterole(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'deleterole'))) return false;
    const arg = ctx.args.join(' ');
    if (!arg) return ctx.reply(CommandsHelp.deleterole);
    const pr = parseRole(ctx.msg.PeerId, arg);
    if (pr < 0 || pr > 100) return ctx.reply('К сожалению, роль с таким приоритетом/названием не найдена.<br>Список доступных ролей: /roles');

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (user.priority <= pr) return ctx.reply('Вы не можете удалять роль, приоритет которой выше или равен вашему.');

    const nick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    db.deleteRole(ctx.msg.PeerId, pr);
    await ctx.reply(`${nick} удалил роль с приоритетом ${pr}`);
    return true;
  },

  async gdeleterole(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'gdeleterole'))) return false;
    const arg = ctx.args.join(' ');
    if (!arg) return ctx.reply(CommandsHelp.deleterole);

    const peer = db.peer(ctx.msg.PeerId);
    if (peer.in_pool === 0) return ctx.reply('Беседа не в объединении.');
    const peers = db.poolPeers(peer.in_pool);
    if (!peers.length) return ctx.reply('Беседа не в объединении.');
    const privileged = canUsePool(ctx, peer, 80);

    let updated = 0;
    for (const p of peers) {
      if (!db.peer(p.peer_id).active && p.peer_id !== ctx.msg.PeerId) continue;
      const user = db.member(p.peer_id, ctx.msg.FromId);
      if (!privileged && user.priority < 80) continue;
      const pr = parseRole(p.peer_id, arg);
      if (pr < 0 || (!privileged && user.priority <= pr)) continue;
      db.deleteRole(p.peer_id, pr);
      updated++;
      const adminNick = nickUrl(p.peer_id, ctx.msg.FromId);
      await api.sendMessage(p.peer_id, `${adminNick} удалил роль с приоритетом ${pr}`);
    }
    if (!updated) await ctx.reply('Роль не найдена или недостаточно прав ни в одной беседе объединения.');
    return true;
  },

  async welcome(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'welcome'))) return false;
    const text = ctx.args.join(' ');
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.welcome_text !== '0' && peer.welcome_text !== '') {
      db.setPeer(ctx.msg.PeerId, { welcome_text: '0' });
      return ctx.reply('Приветствие беседы было удалено. Для установки повторно отправьте команду с текстом.');
    }
    if (!text) return ctx.reply(CommandsHelp.welcome);
    if (text.length > 1000 && !db.peerIsVip(ctx.msg.PeerId))
      return ctx.reply('Использовать больше 1000 символов в приветствии можно только в VIP беседах.');
    if (text.length > 2000) return ctx.reply('Использовать больше 2000 символов в приветствии нельзя.');
    db.setPeer(ctx.msg.PeerId, { welcome_text: text });
    await ctx.reply('Приветствие беседы было успешно установлено.');
    return true;
  },

  async setrules(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'setrules'))) return false;
    const text = ctx.args.join(' ');
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.rules_text !== '0' && peer.rules_text !== '') {
      db.setPeer(ctx.msg.PeerId, { rules_text: '0' });
      return ctx.reply('Правила беседы были удалены. Для установки повторно отправьте команду с текстом.');
    }
    if (!text) return ctx.reply(CommandsHelp.setrules);
    if (text.length > 1000 && !db.peerIsVip(ctx.msg.PeerId))
      return ctx.reply('Использовать больше 1000 символов в правилах можно только в VIP беседах.');
    if (text.length > 5000) return ctx.reply('Использовать больше 5000 символов в правилах нельзя.');
    db.setPeer(ctx.msg.PeerId, { rules_text: text });
    await ctx.reply('Правила беседы были успешно установлены.');
    return true;
  },

  async setpublic(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'setpublic'))) return false;
    const arg = ctx.args[0];
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);

    if (!arg || arg === '0') {
      db.setPeer(ctx.msg.PeerId, { group_id: 0 });
      return ctx.reply(`${adminNick} отключил проверку на вступление в группу.`);
    }
    const id = await api.resolveId(arg);
    if (!id || id >= 0) return ctx.reply(CommandsHelp.public);
    db.setPeer(ctx.msg.PeerId, { group_id: -id });
    await ctx.reply(`${adminNick} установил проверку на вступление в [club${-id}|паблик].`);
    return true;
  },

  async kickgroup(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'kickgroup'))) return false;
    const peer = db.peer(ctx.msg.PeerId);
    if (!peer.group_id || !peer.access_token)
      return ctx.reply('У данной беседы нет привязанного сообщества, либо отсутствует привязанный токен.<br><br>Привязать токен: !peertoken<br>Привязать группу: !setpublic');

    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка обработки команды - возможно, у бота нет прав администратора в беседе.');
    const ids = res.items.filter(i => i.member_id > 0).map(i => i.member_id);
    if (ids.length >= 150) return ctx.reply('Команда не рабоатет, если в конференции или в группе более 150 участников в целях безопасности.');

    const groupRes = await api.call('groups.getMembers', {
      group_id: peer.group_id, access_token: peer.access_token
    });
    if (!groupRes) return ctx.reply('Ошибка обработки команды - возможно, у бота нет прав администратора в беседе, либо введен неправильный ID группы.');
    if (groupRes.count >= 150) return ctx.reply('Команда не рабоатет, если в конференции или в группе более 150 участников в целях безопасности.');

    const groupIds = groupRes.items || [];
    const notInPeer = groupIds.filter(id => !ids.includes(id) && id > 0);
    if (!notInPeer.length) return ctx.reply('Все участники группы состоят в беседе.');

    const names = await api.getNames(notInPeer);
    let text = 'Список на исключение из группы участников:<br><br>';
    notInPeer.forEach((id, i) => { text += `${i + 1}. ${api.mention(id, names[id] || 'Пользователь')}<br>`; });

    if (ctx.args[0] !== 'kick') {
      const timeElapsed = 2 * notInPeer.length;
      text += `<br>Примерное время ожидания: ${timeElapsed} секунд.`;
      const kb = api.keyboard([[{ label: 'начать', command: 'kickgroup kick', color: 'negative' }]]);
      return ctx.reply(text, { keyboard: kb });
    }

    text += `<br>Пожалуйста, подождите. По окончании работы бот оповестит вас об этом в конференцию.`;
    await ctx.reply(text);

    const listNotKicked = [];
    for (const id of notInPeer) {
      const r = await api.call('groups.removeUser', {
        group_id: peer.group_id, user_id: id, access_token: peer.access_token
      });
      if (!r) listNotKicked.push(id);
      await new Promise(r => setTimeout(r, 2000));
    }
    if (!listNotKicked.length) {
      await ctx.reply('Все вышеперечисленные участники были исключены из группы.');
      return true;
    }
    const nickNotKicked = await api.getNames(listNotKicked);
    let errText = 'Произошла ошибка и участники не были исключены:<br><br>';
    listNotKicked.forEach((id, i) => {
      errText += `${i + 1}. ${api.mention(id, nickNotKicked[id] || 'Пользователь')}<br>`;
    });
    await ctx.reply(errText);
    return true;
  },

  async modlog(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'modlog'))) return false;
    const arg = (ctx.args[0] || '').toLowerCase();
    if (arg === 'off' || arg === '0' || arg === 'выкл' || arg === 'удалить') {
      db.setPeer(ctx.msg.PeerId, { log_peer: 0 });
      return ctx.reply('Лог-канал модерации отключён.');
    }
    if (!ctx.msg.IsChat) return ctx.reply('Эту команду нужно использовать в беседе, которая станет лог-каналом.');
    db.setPeer(ctx.msg.PeerId, { log_peer: ctx.msg.PeerId });
    return ctx.reply('Этот чат назначен лог-каналом действий модерации. Отключить: /modlog off');
  },

  async captcha(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'captcha'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    const arg = (ctx.args[0] || '').toLowerCase();
    const enable = arg === 'on' || arg === 'вкл' || arg === '1' ? true
      : arg === 'off' || arg === 'выкл' || arg === '0' ? false
      : !p.captcha;
    db.setPeer(ctx.msg.PeerId, { captcha: enable ? 1 : 0 });
    await ctx.reply(enable
      ? 'Капча при вступлении включена: новые участники должны решить пример.'
      : 'Капча при вступлении отключена.');
    return true;
  },

  async inactive(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'inactive'))) return false;
    const days = parseInt(ctx.args[0]) || 0;
    const kick = ctx.args[1] === 'kick';
    if (days < 2 || days > 30)
      return ctx.reply('Необходимо указать, за какой период нужно показать/исключить неактивных пользователей (от 2 до 30).<br><br>Пример: !неактив 3');

    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка обработки команды - возможно, у бота нет прав администратора в беседе.');

    const ids = res.items.filter(i => i.member_id > 0).map(i => i.member_id);
    const minDate = new Date(Date.now() - days * 86400_000);
    const toKick = [];

    for (const id of ids) {
      const mem = db.member(ctx.msg.PeerId, id);
      if (mem.priority !== 0) continue;
      if (new Date(mem.date_reg) > minDate) continue;
      const active = db.all(
        `SELECT * FROM stats WHERE peer_id = @p AND user_id = @u ORDER BY date_create DESC LIMIT 1`,
        { p: ctx.msg.PeerId, u: id }
      );
      if (!active.length) toKick.push(id);
      else {
        const [yy, mm, dd] = String(active[0].date_create).split('_').map(Number);
        const lastDate = new Date(yy, (mm || 1) - 1, dd || 1);
        if (isNaN(lastDate.getTime()) || lastDate < minDate) toKick.push(id);
      }
    }

    if (!toKick.length) return ctx.reply('Нет пользователей, не проявлявших активности за указанный период.');

    if (kick) {
      const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
      await ctx.reply(`${adminNick} инициировал исключение неактивных участников за '${days}' дней.<br>Бот начал исключение и автоматически оповестит вас по окончании работ.`);
      for (const id of toKick) await api.kickUser(ctx.msg.PeerId, id);
      await ctx.reply(`${adminNick} инициировал исключение неактивных участников за '${days}' дней.<br>Бот закончил исключение неактивных участников.`);
    } else {
      const names = await api.getNames(toKick);
      let text = 'Список на исключение из беседы:<br><br>';
      toKick.forEach((id, i) => { text += `${i + 1}. ${api.mention(id, names[id] || 'Пользователь')}<br>`; });
      const kb = api.keyboard([[{ label: 'исключить', command: `inactive ${days} kick`, color: 'negative' }]]);
      await ctx.reply(text, { keyboard: kb });
    }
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