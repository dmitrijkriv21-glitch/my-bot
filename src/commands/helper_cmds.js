import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl, splitTarget } from '../core/cmdChecker.js';
import { addMinutes, addDays, nowStr, formatDate, secondsWord, emojiCount } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { config } from '../../config.js';
import { cache } from '../core/cache.js';
import { modLog } from '../core/modlog.js';

const cmds = {
  async mute(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'mute'))) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.mute);

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId)
      return ctx.reply('Вы не можете заблокировать чат участнику, роль которого выше или равна вашей.');

    const minStr = rest[0];
    let mins = parseInt(minStr);
    let reasonArr = rest.slice(1);
    if (minStr !== undefined && isNaN(mins)) {
      mins = 10;
      reasonArr = rest;
    }
    if (isNaN(mins) || mins <= 0) mins = 10;
    const reason = reasonArr.join(' ') || 'не указана';
    if (mins > 10000) mins = 10000;

    const until = addMinutes(mins);
    db.setMute(ctx.msg.PeerId, target, until);
    db.log(ctx.msg.PeerId, 5, ctx.msg.FromId, target, 'выдал блокировку чата', reason);
    await modLog(ctx.msg.PeerId, 'Мут чата', ctx.msg.FromId, target, `${mins} мин. Причина: ${reason}`);

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const time = new Date(Date.now() + mins * 60_000).toLocaleString('ru-RU');

    const kb = api.keyboard([[{ label: 'Отмена', command: `unmute id${target}`, color: 'positive' }]]);
    await ctx.reply(
      `${nick} получил(а) блокировку чата.<br><br>` +
      `Причина: ${reason}<br>` +
      `Выдал: ${adminNick}<br>` +
      `Дата окончания: ${time}`,
      { keyboard: kb }
    );
    return true;
  },

  async unmute(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'unmute'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.unmute);

    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);

    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId)
      return ctx.reply('Вы не можете разблокировать чат участнику, роль которого выше или равна вашей.');

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    db.setMute(ctx.msg.PeerId, target, null);
    db.log(ctx.msg.PeerId, 4, ctx.msg.FromId, target, 'снял блокировку чата');
    await modLog(ctx.msg.PeerId, 'Снятие мута', ctx.msg.FromId, target);
    await ctx.reply(`${nick} больше не имеет блокировки чата.<br>Снял: ${adminNick}`);
    return true;
  },

  async kick(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'kick'))) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.kick);

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId)
      return ctx.reply('Вы не можете исключить участника, роль которого выше или равна вашей.');

    if (tm.gamemode && user.priority < tm.gamemode)
      return ctx.reply('Вы не можете исключить участника, у него иммунитет.');

    const reason = rest.join(' ') || 'не указана';
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);

    const res = await api.kickUser(ctx.msg.PeerId, target);
    if (res === null)
      return ctx.reply(`${nick} не состоит в конференции, либо имеет права Администратора в беседе.`);

    db.setPriority(ctx.msg.PeerId, target, 0);
    db.log(ctx.msg.PeerId, 3, ctx.msg.FromId, target, 'исключил', reason);
    await modLog(ctx.msg.PeerId, 'Исключение из беседы', ctx.msg.FromId, target, `Причина: ${reason}`);

    const kb = api.keyboard([[{ label: 'Заблокировать', command: `ban id${target}`, color: 'negative' }]]);
    let text = '';
    if (tm.mute) {
      db.setMute(ctx.msg.PeerId, target, null);
      text += `⚠ У [id${target}|пользователя] была блокировка чата, снята автоматически.<br><br>`;
    }
    text += `${nick} был исключён.<br>Причина: ${reason}<br>Исключил: ${adminNick}`;
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async warn(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'warn'))) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.warn);

    db.cleanExpiredWarns(ctx.msg.PeerId, target);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId)
      return ctx.reply('Вы не можете выдать предупреждение участнику, роль которого выше или равна вашей.');

    const reason = rest.join(' ') || 'не указана';
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const warns = tm.warns;

    db.addWarn(ctx.msg.PeerId, target, ctx.msg.FromId, reason);
    db.setWarns(ctx.msg.PeerId, target, warns + 1);
    db.log(ctx.msg.PeerId, 6, ctx.msg.FromId, target, 'выдал предупреждение', reason);
    await modLog(ctx.msg.PeerId, 'Предупреждение', ctx.msg.FromId, target, `Причина: ${reason} (${warns + 1}/3)`);

    if (warns >= 2) {
      db.clearWarns(ctx.msg.PeerId, target);
      if (tm.priority > 0) {
        const roleName = db.roleName(ctx.msg.PeerId, tm.priority);
        db.setPriority(ctx.msg.PeerId, target, 0);
        await ctx.reply(`${nick} (${roleName}) получил предупреждение (3/3) и лишён роли.<br>Причина: ${reason}<br>Выдал: ${adminNick}`);
      } else {
        const kick = await api.kickUser(ctx.msg.PeerId, target);
        db.setPriority(ctx.msg.PeerId, target, 0);
        if (kick === null) {
          await ctx.reply(`${nick} получил предупреждение (3/3), но бот не смог исключить участника.`);
        } else {
          await ctx.reply(`${nick} получил предупреждение (3/3) и исключён.<br>Причина: ${reason}<br>Выдал: ${adminNick}`);
        }
      }
    } else {
      const kb = api.keyboard([[{ label: 'Отмена', command: `unwarn id${target}`, color: 'positive' }]]);
      await ctx.reply(
        `${nick} получил предупреждение (${warns + 1}/3).<br>Причина: ${reason}<br>Выдал: ${adminNick}`,
        { keyboard: kb }
      );
    }
    return true;
  },

  async unwarn(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'unwarn'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.unwarn);

    const target = Number(targetStr);
    db.cleanExpiredWarns(ctx.msg.PeerId, target);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    if (user.priority <= tm.priority)
      return ctx.reply('Вы не можете снять предупреждение участнику, роль которого выше или равна вашей.');

    if (tm.warns <= 0) return ctx.reply('У пользователя нет предупреждений.');

    const warns = db.activeWarns(ctx.msg.PeerId, target);
    if (warns.length) db.deleteWarn(warns[0].id);
    db.setWarns(ctx.msg.PeerId, target, tm.warns - 1);
    db.log(ctx.msg.PeerId, 7, ctx.msg.FromId, target, 'снял предупреждение');
    await modLog(ctx.msg.PeerId, 'Снятие предупреждения', ctx.msg.FromId, target);

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    await ctx.reply(`${adminNick} снял предупреждение ${nick}<br>Количество: ${tm.warns - 1}/3`);
    return true;
  },

  async getwarn(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'getwarn'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.getwarn);

    const target = Number(targetStr);
    const tm = db.member(ctx.msg.PeerId, target);
    if (tm.warns <= 0) return ctx.reply(`У [id${target}|пользователя] нет предупреждений.`);

    const nick = nickUrl(ctx.msg.PeerId, target);
    const warns = db.activeWarns(ctx.msg.PeerId, target);
    let text = `${nick} имеет предупреждения.<br><br>`;
    for (let i = 0; i < warns.length; i++) {
      const w = warns[i];
      const adminNick = nickUrl(ctx.msg.PeerId, w.admin_id);
      text += `${i + 1}. Выдал: ${adminNick} | ${w.reason} | ${formatDate(w.date_add)}<br>`;
    }
    await ctx.reply(text);
    return true;
  },

  async warnhistory(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'warnhistory'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.warnhistory);

    const target = Number(targetStr);
    const history = db.warnHistory(ctx.msg.PeerId, target, 20);
    if (!history.length) return ctx.reply('Пользователь не имел предупреждений.');

    const nick = nickUrl(ctx.msg.PeerId, target);
    let text = `${nick} имел предупреждения.<br><br>`;
    history.forEach((w, i) => {
      const adminNick = nickUrl(ctx.msg.PeerId, w.admin_id);
      text += `${i + 1}. ${w.deleted ? 'X' : 'V'} Выдал: ${adminNick} | ${w.reason} | ${formatDate(w.date_add)}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async warnlist(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'warnlist'))) return false;
    const members = db.all(`SELECT user_id, warns FROM peer_members WHERE peer_id = @p AND warns > 0 ORDER BY warns DESC`, { p: ctx.msg.PeerId });
    if (!members.length) return ctx.reply('Нет пользователей с предупреждениями.');

    const names = await api.getNames(members.map(m => m.user_id));
    let text = 'Список пользователей с предупреждениями:<br>';
    members.forEach((m, i) => {
      text += `${i + 1}. ${api.mention(m.user_id, names[m.user_id] || m.user_id)} - ${m.warns}/3<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async getban(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'getban'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.getban);

    const target = Number(targetStr);
    const ban = db.getBan(ctx.msg.PeerId, target);
    if (!ban) return ctx.reply(`${nickUrl(ctx.msg.PeerId, target)} не заблокирован.`);

    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ban.admin_id);
    const until = ban.date_unban ? formatDate(ban.date_unban) : 'перманентно';

    const kb = api.keyboard([[{ label: 'Разблокировать', command: `unban id${target}`, color: 'positive' }]]);
    await ctx.reply(
      `Информация о блокировке:<br><br>` +
      `${nick} в списке заблокированных.<br>` +
      `Заблокировал: ${adminNick}<br>` +
      `Дата: ${formatDate(ban.date_add)}<br>` +
      `Срок: ${until}<br>` +
      `Причина: ${ban.reason || 'не указана'}`,
      { keyboard: kb }
    );
    return true;
  },

  async notmention(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'notmention'))) return false;
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.no_mention) {
      db.setNoMention(ctx.msg.PeerId, ctx.msg.FromId, false);
      await ctx.reply('Теперь вы будете получать оповещения.');
    } else {
      db.setNoMention(ctx.msg.PeerId, ctx.msg.FromId, true);
      await ctx.reply('Бот больше не будет оповещать при вызове.');
    }
    return true;
  },

  async zov(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'zov'))) return false;
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.set_mentions === 0) return ctx.reply('Упоминания (уведомления) отключены в настройках беседы.');
    const text = ctx.args.join(' ') || 'Причина не указана.';
    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка получения данных.');

    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    let msg = `Вы были вызваны ${adminNick} беседы.<br><br>Причина: ${text}<br><br>`;
    for (const item of res.items) {
      if (item.member_id > 0) {
        const mem = db.member(ctx.msg.PeerId, item.member_id);
        if (!mem.no_mention) msg += `[id${item.member_id}|&#8300;]`;
      }
    }
    await ctx.reply(msg);
    return true;
  },

  async reg(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'reg'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.reg);

    const target = Number(targetStr);
    try {
      const res = await fetch(`https://vk.com/foaf.php?id=${target}`);
      const xml = await res.text();
      const m = xml.match(/ya:created dc:date="([^"]+)"/);
      if (!m) return ctx.reply('Не удалось получить дату регистрации.');
      const date = new Date(m[1]).toLocaleString('ru-RU');
      const nick = nickUrl(ctx.msg.PeerId, target);
      await ctx.reply(`Дата регистрации ${nick}: ${date}`);
    } catch {
      await ctx.reply('Ошибка загрузки данных.');
    }
    return true;
  },

  async stats(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'stats'))) return false;

    let target = ctx.msg.ReplyMessage?.from_id;
    if (!target) {
      if (ctx.args[0]) {
        target = await api.resolveId(ctx.args[0]);
        if (!target) return ctx.reply('Пользователь не найден.');
      } else target = ctx.msg.FromId;
    }

    const tm = db.member(ctx.msg.PeerId, target);
    const tGlobal = db.account(target);
    const names = await api.getNames([target]);
    const nickname = tm.nick || names[target] || 'Пользователь';
    const status = db.roleName(ctx.msg.PeerId, tm.priority);

    let vipStatus = 'нет';
    let vipTime = '-';
    if (tGlobal.vip_type != 0) {
      vipStatus = `𝑽𝑰𝑷 - ${tGlobal.vip_type}`;
      vipTime = tGlobal.vip ? formatDate(tGlobal.vip) : '∞';
    }

    const peer = db.peer(ctx.msg.PeerId);
    let inviterText = '-';
    if (peer.inviter && peer.inviter !== 0) {
      const invNames = await api.getNames([peer.inviter]);
      inviterText = api.mention(peer.inviter, invNames[peer.inviter] || 'Пользователь');
    }

    const mute = tm.mute ? 'есть' : 'нет';
    const dateReg = new Date(String(tm.date_reg).replace(' ', 'T')).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }).replace(',', '');

    const text =
      `🔍 Информация о пользователе:<br><br>` +
      `🗣 Статус: ${status}<br>` +
      `⚠ Предупреждений: ${tm.warns}/3<br>` +
      `📄 Никнейм: ${nickname}<br>` +
      `🚧 Блокировка чата: ${mute}<br>` +
      `📅 Дата появления в чате: ${dateReg}<br><br>` +
      `📋 Глобальная информация:<br>` +
      `💎 VIP статус: ${vipStatus}<br>` +
      `💎 Действует до: ${vipTime}<br>` +
      `👫 Пригласил(а): ${inviterText}<br>` +
      `⚙ ID: ${target}`;

    await ctx.reply(text);
    return true;
  },

  async chatinfo(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'chatinfo'))) return false;
    const peer = db.peer(ctx.msg.PeerId);
    let vip = 'отсутствует';
    if (db.peerIsVip(ctx.msg.PeerId)) vip = 'до ' + new Date(peer.vip).toLocaleString('ru-RU');
    const ownerName = await api.getUser(peer.owner);
    await ctx.reply(
      'Информация о беседе:<br><br>' +
      'ID: ' + ctx.msg.ChatId + '<br>' +
      'Создатель: ' + (peer.owner < 0 ? `[club${String(peer.owner).slice(1)}|Сообщество]` : api.mention(peer.owner, ownerName)) + '<br>' +
      'VIP: ' + vip
    );
    return true;
  },

  async getnick(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'getnick'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.getnick);
    const target = Number(targetStr);
    const tm = db.member(ctx.msg.PeerId, target);
    if (!tm.nick) {
      const url = target < 0 ? `[club${String(target).slice(1)}|сообщества]` : `[id${target}|пользователя]`;
      return ctx.reply(`Никнейм ${url} не установлен.`);
    }
    const kb = api.keyboard([[{ label: 'Удалить ник', command: `rnick id${target}`, color: 'negative' }]]);
    await ctx.reply(
      `Никнейм ${target < 0 ? `[club${String(target).slice(1)}|сообщества]` : `[id${target}|пользователя]`}: ${tm.nick}`,
      { keyboard: kb }
    );
    return true;
  },

  async setnick(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'setnick'))) return false;
    const [targetStr, nick] = await getArguments(ctx.msg, ['id', 'text']);
    if (!targetStr || !nick) return ctx.reply(CommandsHelp.setnick);
    const target = Number(targetStr);
    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    const peer = db.peer(ctx.msg.PeerId);
    if (user.priority <= tm.priority && peer.owner !== ctx.msg.FromId)
      return ctx.reply('Вы не можете менять ник пользователя, роль которого выше или равна вашей.');

    if (emojiCount(nick) >= 1) {
      const hasVip = db.userIsVip(ctx.msg.FromId) || db.peerIsVip(ctx.msg.PeerId);
      if (!hasVip) return ctx.reply('В никнейме найдены эмодзи. Для их использования нужен VIP статус.');
    }

    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const text = tm.nick
      ? `${adminNick} изменил никнейм ${target < 0 ? `[club${String(target).slice(1)}|сообществу]` : `[id${target}|пользователю]`}.<br><br>${tm.nick} >> ${nick}`
      : `${adminNick} установил никнейм ${target < 0 ? `[club${String(target).slice(1)}|сообществу]` : `[id${target}|пользователю]`}.<br><br>Новый никнейм: ${nick}`;

    db.setNick(ctx.msg.PeerId, target, nick);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, target, 'установил никнейм', nick, tm.nick || '');
    const kb = api.keyboard([[{ label: 'Удалить ник', command: `rnick id${target}`, color: 'negative' }]]);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  async snick(ctx) { return cmds.setnick(ctx); },

  async removenick(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'removenick'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.removenick);
    const target = Number(targetStr);
    const tm = db.member(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    if (tm.nick) {
      db.setNick(ctx.msg.PeerId, target, null);
      db.log(ctx.msg.PeerId, 11, ctx.msg.FromId, target, 'удалил никнейм', tm.nick);
      await ctx.reply(`${adminNick} удалил никнейм ${target < 0 ? `[club${String(target).slice(1)}|сообществу]` : `[id${target}|пользователю]`}.<br><br>Прошлый: ${tm.nick}`);
    } else {
      await ctx.reply(`${target < 0 ? `[club${String(target).slice(1)}|Сообщество]` : `[id${target}|Пользователь]`} не имеет никнейма.`);
    }
    return true;
  },

  async nicknames(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'nicknames'))) return false;
    const nicks = db.nicksList(ctx.msg.PeerId);
    if (!nicks.length) return ctx.reply('Пользователей с никами нет.');
    const names = await api.getNames(nicks.map(n => n.user_id));
    let text = 'Список пользователей с никнеймами:<br><br>';
    nicks.forEach((n, i) => {
      text += `${i + 1}. ${api.mention(n.user_id, names[n.user_id] || n.user_id)} - ${n.nick}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async nonames(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'nonames'))) return false;
    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка получения данных.');
    const ids = res.items.filter(i => i.member_id > 0).map(i => i.member_id);
    const names = await api.getNames(ids);
    let text = 'Список пользователей без никнеймов:<br><br>';
    let i = 0;
    for (const id of ids) {
      const mem = db.member(ctx.msg.PeerId, id);
      if (mem.nick === null || mem.nick === '') {
        i++;
        text += `${i}. ${api.mention(id, names[id] || id)}<br>`;
      }
    }
    await ctx.reply(text);
    return true;
  },

  async checknicks(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'checknicks'))) return false;
    const nicks = db.nicksList(ctx.msg.PeerId);
    if (!nicks.length) return ctx.reply('Нет установленных никнеймов.');
    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка получения данных.');
    const activeIds = res.items.map(i => i.member_id);
    const notInChat = nicks.filter(n => !activeIds.includes(n.user_id));
    if (!notInChat.length) return ctx.reply('Все пользователи с никнеймами в беседе.');
    const names = await api.getNames(notInChat.map(n => n.user_id));
    let text = 'Никнеймы отсутствующих в беседе удалены:<br><br>';
    notInChat.forEach((n, i) => {
      text += `${i + 1}. ${api.mention(n.user_id, names[n.user_id] || n.user_id)}<br>`;
      db.setNick(ctx.msg.PeerId, n.user_id, null);
    });
    await ctx.reply(text);
    return true;
  },

  async logs(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'logs'))) return false;
    const [targetStr, pageStr] = await getArguments(ctx.msg, ['id', 'int']);
    if (!targetStr) return ctx.reply(CommandsHelp.logs);
    const target = Number(targetStr);
    const page = Math.max(1, Number(pageStr) || 1);
    const perPage = 25;
    const totalCount = db.get(
      `SELECT COUNT(*) as c FROM logs WHERE peer_id = @p AND (user_id = @u OR target_id = @u)`,
      { p: ctx.msg.PeerId, u: target }
    )?.c || 0;
    const logs = db.userLogs(ctx.msg.PeerId, target, page * perPage);
    if (!logs.length) return ctx.reply('Действий пользователя нет.');
    const start = (page - 1) * perPage;
    const pageLogs = logs.slice(start, start + perPage);
    const userIds = new Set([target]);
    pageLogs.forEach(l => { userIds.add(l.user_id); if (l.target_id) userIds.add(l.target_id); });
    const names = await api.getNames([...userIds]);
    let text = 'Список последних действий:<br><br>';
    pageLogs.forEach((l, i) => {
      text += `${start + i + 1}. ${api.mention(l.user_id, names[l.user_id] || 'Пользователь')} ${l.text}`;
      if (l.target_id) text += ` ${api.mention(l.target_id, names[l.target_id] || 'Пользователь')}`;
      text += '<br>';
    });
    const total = Math.ceil(totalCount / perPage) || 1;
    text += `<br>Страница: ${page}<br>Всего: ${total}`;
    await ctx.reply(text);
    return true;
  },

  async quest(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'quest'))) return false;

    const adm = db.admin(ctx.msg.FromId);
    const isStaff = config.owners.includes(ctx.msg.FromId) || adm;
    if (!isStaff) return ctx.reply('Нет доступа.');

    const key = `target_getquest_${ctx.msg.FromId}`;
    if (cache.get(key)) return ctx.reply(`Вы уже рассматриваете #${cache.get(key)}.<br><br>/work ${cache.get(key)}.`);
    const openQuest = db.get(
      `SELECT peer_id FROM peers WHERE sys_mention_worker = @u AND sys_mention_non_active = 0 AND active = 0 LIMIT 1`,
      { u: ctx.msg.FromId }
    );
    if (openQuest) {
      cache.set(key, openQuest.peer_id, 300);
      return ctx.reply(`Вы уже рассматриваете #${openQuest.peer_id}.<br><br>/work ${openQuest.peer_id}.`);
    }

    const rows = db.all(`SELECT * FROM peers WHERE active = 0 AND inviter != 0 AND sys_mention_worker = 0 ORDER BY date_last ASC LIMIT 1`);
    if (!rows.length) return ctx.reply('На данный момент нет бесед, которые деактивировали бота.');

    const p = rows[0];
    const url = await api.getNames([p.owner, p.inviter].filter(x => x));
    let text = `Вам попалась деактивированная беседа.<br><br>`;
    text += `ID: ${p.peer_id}<br>`;
    text += p.owner ? `Владелец: ${api.mention(p.owner, url[p.owner] || 'Пользователь')}<br>` : 'Владелец: - (не была ни разу активирована)<br>';
    text += `Пригласил бота: ${api.mention(p.inviter, url[p.inviter] || 'Пользователь')}<br>`;
    text += `Последнее название: ${p.title}<br>`;
    text += `Последнее количество человек: ${p.current_members}<br>`;
    text += `Последняя активность: ${p.date_last}<br>`;
    text += `Дата добавления бота в беседу: ${p.date_reg}<br>`;
    text += `<br>Обратите внимание, вы не сможете взять следующую беседу, пока не закроете эту.<br>`;
    text += `Используйте для дальнейших действий команду /work ${p.peer_id}.`;

    cache.set(key, p.peer_id, 300);
    db.setPeer(p.peer_id, { sys_mention_worker: ctx.msg.FromId, sys_mention_date: nowStr() });
    await ctx.reply(text);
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