import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { commandsCheck, getArguments, nickUrl, splitTarget } from '../core/cmdChecker.js';
import { emojiCount, emojiClear, nowStr, parseSqlDate, formatDate, addDays } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { cache } from '../core/cache.js';
import { getStaffInfo } from '../data/staffRoles.js';

const HELP_SECTIONS = {
  mod: {
    title: '🛡 Модерация',
    text: '!mute [ID/реплай] (минуты) (причина) - мут чата<br>' +
      '!unmute, !kick, !warn, !unwarn, !getwarn, !warnhistory, !warnlist<br>' +
      '!ban [ID] (дни) (причина), !unban, !banlist [стр.], !getban<br>' +
      '!setrole, !removerole, !addhelper, !addmoder, !addadmin, !roles<br>' +
      '!silence kick|delete - режим тишины<br>' +
      '!filters, !filteradd, !filterdel, !filteredit - фильтр фраз<br>' +
      '!settings, !modlog [off] - лог-канал, !captcha [on/off]'
  },
  games: {
    title: '🎮 Игры и развлечения',
    text: '!мафия - начать лобби; !топмафия - рейтинг игроков<br>' +
      '!казино [сумма|все], !рулетка [сумма] [красный|чёрный]<br>' +
      '!брак [ID], !браки, !развод - браки<br>' +
      '!рабы, !buyslave, !sellslave, !jobslave, !armourslave, !slavepay<br>' +
      '!баллотироваться, !выборы, !голосовать [ID], !итогивыборов'
  },
  econ: {
    title: '💰 Экономика',
    text: '!баланс, !профиль, !бонус, !топ [стр.], !топруб [стр.]<br>' +
      '!shop [категория] [ID], !property, !sellprop [категория]<br>' +
      '!pay [ID] [сумма], !обмен [евро], !transfertwo [евро]<br>' +
      '!банк [put/take/инфо] [сумма] - вклад под 2% в сутки<br>' +
      '!страна, !страны, !гражданство [страна], !казна<br>' +
      '!ежедневка [забрать] - квест дня, !достижения'
  },
  tickets: {
    title: '🎫 Тикеты и поддержка',
    text: '!report [#категория] [текст] - создать тикет или дополнить открытый<br>' +
      '!markrep [ID тикета] [0-5] - оценить закрытый тикет<br>' +
      'Вложения (фото, документы) сохраняются и пересылаются администратору'
  }
};

function buildStaffHelp(userId) {
  let current = 'Владелец бота';
  if (!config.owners.includes(userId)) {
    const adm = db.admin(userId);
    const info = getStaffInfo(adm?.staff_role);
    current = `${info.name} (уровень ${info.level})`;
  }

  return '👑 Персонал: команды по уровням<br><br>' +
    `Ваш уровень: ${current}<br><br>` +
    '🔹 10 - Агент Поддержки:<br>' +
    '/reports, /getreport, /getdialog, /sysadmins, /sponsors - просмотр тикетов и сотрудников<br>' +
    '/openreport, /closereport, /answer - работа с тикетами<br><br>' +
    '🔹 20 - Старший Агент Поддержки (дополнительно):<br>' +
    '/banreport - запрет отправки тикетов<br><br>' +
    '🔹 30 - Заместитель Куратора Агентов (дополнительно):<br>' +
    '/sysban - блокировка пользователя ботом<br><br>' +
    '🔹 40 - Куратор Агентов Поддержки (дополнительно):<br>' +
    '/sysunban - разблокировка бота<br>' +
    '/giverub (/givemoney), /giveeuro - выдача денег<br><br>' +
    '🔹 50 - Заместитель Руководителя (дополнительно):<br>' +
    '/givevip, /getinvite, /stickers - VIP и сервис<br><br>' +
    '🔹 60 - Руководитель (дополнительно):<br>' +
    '/sysinfo, /agent, /sys_give, /unbanreport<br>' +
    '/spam (/рассылка), /getbotstats<br>' +
    '/quest, /work, /sys_work, /closepeer, /closecomm, /closequest, /infoquest - квесты<br><br>' +
    '🔹 70 - Заместитель Директора (дополнительно):<br>' +
    '/sysrole, /gsysrole - системные роли в беседе / объединении<br><br>' +
    '🔹 80 - Директор (дополнительно):<br>' +
    '/setstaff [ID] [роль], /removestaff [ID] - назначение и снятие должностей<br>' +
    '/giveagent, /givesenior, /givedepcurator, /givecurator, /givedephead, /givehead, /givedepdirector - выдача должностей ниже 80<br><br>' +
    '🔹 90 - Генеральный Директор (дополнительно):<br>' +
    '/givedirector [ID] - выдача должности Директора<br><br>' +
    '👑 Только владелец бота:<br>' +
    '/giveceo [ID], /check [ID], /uncheck [ID], /async [ID|-1], /settoken [токен]';
}

const cmds = {
  async help(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();
    if (sub === 'cat' || sub === 'раздел') {
      const key = (ctx.args[1] || '').toLowerCase();
      if (key === 'staff') {
        const isStaff = config.owners.includes(ctx.msg.FromId) || !!db.admin(ctx.msg.FromId);
        if (!isStaff) return ctx.reply('Нет доступа.');
        return ctx.reply(buildStaffHelp(ctx.msg.FromId));
      }
      const sec = HELP_SECTIONS[key];
      if (!sec) return ctx.reply('Раздел не найден.');
      return ctx.reply(`${sec.title}<br><br>${sec.text}`);
    }
    const rows = [
      [{ label: '🛡 Модерация', command: 'help cat mod', color: 'secondary' }, { label: '🎮 Игры', command: 'help cat games', color: 'secondary' }],
      [{ label: '💰 Экономика', command: 'help cat econ', color: 'secondary' }, { label: '🎫 Тикеты', command: 'help cat tickets', color: 'secondary' }],
      [{ label: '👑 Персонал', command: 'help cat staff', color: 'secondary' }]
    ];
    await ctx.reply('📚 Справка по разделам. Выберите категорию:', { keyboard: api.keyboard(rows) });
    return true;
  },

  async ping(ctx) {
    const start = Date.now();
    await ctx.reply(`Понг! Задержка: ${Date.now() - start}ms`);
    return true;
  },

  async gc(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'gc'))) return false;
    const mem = process.memoryUsage();
    const uptime = process.uptime();
    const d = Math.floor(uptime / 86400);
    const h = Math.floor((uptime % 86400) / 3600);
    const m = Math.floor((uptime % 3600) / 60);
    const s = Math.floor(uptime % 60);
    await ctx.reply(
      `Memory Usage: ${Math.round(mem.rss / 1024 / 1024)} MB<br>` +
      `Uptime: ${d}d ${h}h ${m}m ${s}s`
    );
    return true;
  },

  async quit(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'quit'))) return false;
    const tm = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const res = await api.kickUser(ctx.msg.PeerId, ctx.msg.FromId);
    if (res === null) return ctx.reply('У вас права администратора - бот не может исключить.');
    if (tm.mute) db.setMute(ctx.msg.PeerId, ctx.msg.FromId, null);
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} вышел из конференции.`);
    return true;
  },

  async online(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'online'))) return false;
    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка получения данных.');

    const ids = res.items.filter(i => i.member_id > 0).map(i => i.member_id);
    const profiles = await api.call('users.get', { user_ids: ids.join(','), fields: 'online,online_mobile,online_app' });
    if (!profiles) return ctx.reply('Ошибка получения данных.');

    const online = profiles.filter(p => p.online === 1);
    if (!online.length) return ctx.reply('Сейчас никого нет в сети.');

    let text = 'Список пользователей в сети:<br><br>';
    online.forEach((p, i) => {
      let device = 'полная версия сайта';
      if (p.online_app === 3682744) device = 'iPad';
      else if (p.online_app === 3140623) device = 'iPhone';
      else if (p.online_app === 2274003) device = 'Android';
      else if (p.online_app === 3697615) device = 'Windows desktop';
      else if (p.online_app === 2685278) device = 'Kate Mobile';
      else if (p.online_mobile === 1) device = 'мобильная версия';
      text += `${i + 1}. ${api.mention(p.id, p.first_name + ' ' + p.last_name)} - ${device}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async mtop(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'mtop'))) return false;
    const args = ctx.args[0];
    const params = {
      mes: 'messages', сообщения: 'messages', words: 'words', слова: 'words',
      commands: 'commands', команды: 'commands', obscen_words: 'obscen_words',
      symbols: 'symbols', voices: 'voices', photos: 'photos', videos: 'videos',
      audios: 'audios', posts: 'posts', stickers: 'stickers', smiles: 'smiles',
    };
    if (!args) {
      const buttons = [
        { label: 'сообщения', command: 'mtop mes', color: 'secondary', type: 'callback' },
        { label: 'слова', command: 'mtop words', color: 'secondary', type: 'callback' },
        { label: 'команды', command: 'mtop commands', color: 'secondary', type: 'callback' },
        { label: 'символы', command: 'mtop symbols', color: 'secondary', type: 'callback' },
      ];
      return ctx.reply('Выберите пункт для сортировки:', { keyboard: api.keyboard([buttons]) });
    }
    const param = params[args.toLowerCase()];
    if (!param) return ctx.reply('Неизвестный параметр.');

    const rows = db.all(
      `SELECT user_id, SUM(${param}) as total FROM stats WHERE peer_id = @p AND user_id > 0 GROUP BY user_id ORDER BY total DESC LIMIT 15`,
      { p: ctx.msg.PeerId }
    );
    if (!rows.length) return ctx.reply('Нет данных.');
    const names = await api.getNames(rows.map(r => r.user_id));
    let text = `Топ по ${args}:<br><br>`;
    rows.forEach((r, i) => {
      text += `${i + 1}. ${api.mention(r.user_id, names[r.user_id] || '-')} - ${r.total}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async voice(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'voice'))) return false;
    if (!db.userIsVip(ctx.msg.FromId)) return ctx.reply('Только для VIP.');
    const text = ctx.args.join(' ');
    if (!text) return ctx.reply(CommandsHelp.voice);

    await api.sendMessage(ctx.msg.PeerId, text);
    await api.deleteMessage(ctx.msg.PeerId, ctx.msg.ConversationMessageId);
    return true;
  },

  async sban(ctx) {
    if (!config.owners.includes(ctx.msg.FromId)) return false;
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target) return ctx.reply(CommandsHelp.ban);
    const reason = rest.join(' ') || 'не указана';
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    if (target > 0) db.addBotBan(target, 1, ctx.msg.FromId, reason, null);
    await ctx.reply(`${nick} получил блокировку.<br>Причина: ${reason}<br>Заблокировал: ${adminNick}`);
    return true;
  },

  async start(ctx) {
    if (!ctx.msg.IsChat) return true;
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.active) return ctx.reply('Конференция уже активна.');

    const res = await api.getConversationMembers(ctx.msg.PeerId);
    if (!res) return ctx.reply('Ошибка активации. Выдайте права администратора боту.');

    let ownerId = 0, isAdmin = 0;
    for (const item of res.items) {
      if (item.is_owner) ownerId = item.member_id;
      if (item.member_id === config.botId) {
        if (item.is_admin) isAdmin = 1;
      } else if (item.is_admin && item.member_id > 0) {
        db.member(ctx.msg.PeerId, item.member_id);
        db.setPriority(ctx.msg.PeerId, item.member_id, 80);
      }
    }
    if (!isAdmin) return ctx.reply('Ошибка активации. Выдайте права администратора боту и повторите.');

    db.setPeer(ctx.msg.PeerId, {
      active: 1,
      owner: ownerId,
      inviter: ctx.msg.FromId,
      vip: addDays(30)
    });
    if (ownerId) db.setPriority(ctx.msg.PeerId, ownerId, 100);

    const kb = api.keyboard([[{ label: 'НАСТРОИТЬ', command: 'setup', color: 'positive', type: 'callback' }]]);
    await ctx.reply(
      'Ваша конференция активирована. Админам присвоена роль главного администратора.<br>' +
      '<br>Список команд: https://vk.ru/wazemanager',
      { keyboard: kb }
    );
    return true;
  },

  async rules(ctx) {
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.rules_text === '0' || !peer.rules_text) return ctx.reply('Правила не установлены. !setrules');
    await ctx.reply('Правила:<br><br>' + peer.rules_text + '<br><br>Удалить: !setrules 0');
    return true;
  },

  async staff(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'staff'))) return false;
    const rows = db.allRolesMembers(ctx.msg.PeerId);
    if (!rows.length) return ctx.reply('Участников с ролями нет.');

    const names = await api.getNames(rows.map(r => r.user_id));
    let text = '';
    let lastPr = -1;
    for (const r of rows) {
      const mem = db.member(ctx.msg.PeerId, r.user_id);
      if (mem.priority !== lastPr) {
        text += `<br>${db.roleName(ctx.msg.PeerId, mem.priority)}:<br>`;
        lastPr = mem.priority;
      }
      const nm = names[r.user_id] || 'Пользователь';
      text += `- ${api.mention(r.user_id, nm)}<br>`;
    }
    const kb = api.keyboard([[
      { label: 'Никнеймы', command: 'nicknames', color: 'positive', type: 'callback' }
    ]]);
    await ctx.reply(text, { keyboard: kb });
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
    const kb = api.keyboard([[{ label: 'Удалить ник', command: `rnick id${target}`, color: 'negative', type: 'callback' }]]);
    await ctx.reply(
      `Никнейм ${target < 0 ? `[club${String(target).slice(1)}|сообщества]` : `[id${target}|пользователя]`}: ${tm.nick}`,
      { keyboard: kb }
    );
    return true;
  },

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
    const perPage = 30;
    const page = Math.max(1, parseInt(ctx.args[0]) || 1);
    const total = Math.ceil(nicks.length / perPage) || 1;
    const pageNicks = nicks.slice((page - 1) * perPage, page * perPage);
    const names = await api.getNames(pageNicks.map(n => n.user_id));
    let text = `Список пользователей с никнеймами (стр. ${page}/${total}):<br><br>`;
    pageNicks.forEach((n, i) => {
      text += `${(page - 1) * perPage + i + 1}. ${api.mention(n.user_id, names[n.user_id] || n.user_id)} - ${n.nick}<br>`;
    });
    const nav = [];
    if (page > 1) nav.push({ label: '◀ Назад', command: `nicknames ${page - 1}`, color: 'secondary' });
    if (page < total) nav.push({ label: 'Вперёд ▶', command: `nicknames ${page + 1}`, color: 'secondary' });
    await ctx.reply(text, nav.length ? { keyboard: api.keyboard([nav]) } : {});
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

  async getdel(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'getdel'))) return false;
    const [idStr] = await getArguments(ctx.msg, ['int']);
    if (!idStr) return ctx.reply(CommandsHelp.getdel);
    const del = db.deletedMsgGet(ctx.msg.PeerId, Number(idStr));
    if (!del) return ctx.reply('Сообщение не найдено.');
    const uid = del.from_id <= 0 ? `[public${String(del.from_id).slice(1)}|Пользователь]` : `[id${del.from_id}|Пользователь]`;
    await ctx.reply(`Сообщение от: ${uid}<br>Текст: '${del.text}'<br>Дата: ${del.date_create}`);
    return true;
  },

  async question(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'question'))) return false;
    const { targetId, targetStr, rest: textArr } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    if (!target || !textArr.length) return ctx.reply(CommandsHelp.question);

    const text = textArr.join(' ');
    if (text.length >= 400) return ctx.reply('Максимум 400 символов.');
    const targetA = db.account(target);
    if (targetA.accept_ls !== 1) return ctx.reply('К сожалению, указанный человек не разрешил получать сообщения от нашего бота, необходимо чтобы он написал [fluxmanager|боту] любое сообщение.');

    const id = db.questionCreate(target, ctx.msg.FromId, text);
    const names = await api.getNames([target, ctx.msg.FromId]);
    const kb = api.keyboard([[
      { label: 'ответить', command: `answerquest ${id}`, color: 'positive', type: 'callback' },
      { label: 'кто автор', command: `whoquest ${id}`, color: 'negative', type: 'callback' }
    ]]);
    await api.sendMessage(target,
      `Вам задали анонимный вопрос (${id}).<br><br>${text}<br><br>Чтобы ответить на вопрос - нажмите на кнопку ниже.`,
      { keyboard: kb }
    );
    await ctx.reply(`${api.mention(target, names[target] || 'Пользователь')} получил(а) Ваш вопрос.<br><br>Как только он(а) ответит - бот отправит сообщение Вам в личные сообщения.`);
    return true;
  },

  async answerquest(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'answerquest'))) return false;
    const [idStr, ...textArr] = ctx.args;
    const id = parseInt(idStr);
    const text = textArr.join(' ');
    if (!id || !text) return ctx.reply(CommandsHelp.answerquest);
    if (text.length >= 400) return ctx.reply('Нельзя отправлять текст, в котором больше или 400 символов.');

    const q = db.get(`SELECT * FROM questions WHERE id = @id`, { id });
    if (!q) return ctx.reply('Вопрос не найден.');
    if (q.user_id !== ctx.msg.FromId) return ctx.reply('Этот вопрос задавали не Вам.');
    if (q.answer) return ctx.reply('Вы уже отвечали на этот вопрос.');

    db.exec(`UPDATE questions SET answer = @a WHERE id = @id`, { a: text, id });
    const names = await api.getNames([ctx.msg.FromId]);
    const kb = api.keyboard([[{ label: 'кто автор', command: `whoquest ${id}`, color: 'negative', type: 'callback' }]]);
    await api.sendMessage(q.from_id, `Вам ответил ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователь')} на вопрос (${id}).<br><br>${text}.`, { keyboard: kb });
    await ctx.reply('Аноним получил(а) Ваш ответ.', { keyboard: kb });
    return true;
  },

  async whoquest(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'whoquest'))) return false;
    const [idStr] = ctx.args;
    const id = parseInt(idStr);
    if (!id) return ctx.reply(CommandsHelp.whoquest);
    const q = db.get(`SELECT * FROM questions WHERE id = @id`, { id });
    if (!q) return ctx.reply('Вопрос не найден.');
    if (q.user_id !== ctx.msg.FromId && !config.owners.includes(ctx.msg.FromId))
      return ctx.reply('Узнать автора анонимного вопроса можно только с подпиской VK DONUT - оформить её можно в нашей группе ВКонтакте.');
    const names = await api.getNames([q.from_id]);
    await ctx.reply(`Вопрос №${id} Вам задал(а) ${api.mention(q.from_id, names[q.from_id] || 'Пользователь')}.`);
    return true;
  },

  async questions(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'questions'))) return false;
    const target = ctx.args[0] ? await api.resolveId(ctx.args[0]) : ctx.msg.FromId;
    if (!target) return ctx.reply(CommandsHelp.questions);

    const rows = db.all(
      `SELECT * FROM questions WHERE user_id = @u OR from_id = @u ORDER BY id DESC LIMIT 20`,
      { u: target }
    );
    if (!rows.length) return ctx.reply('Вопросов нет.');
    const isSelf = target === ctx.msg.FromId;
    let text = isSelf ? 'Список ваших вопросов (последние 10):<br><br>' : 'Список последних вопросов пользователя:<br><br>';
    let iter = 0;
    for (const q of rows) {
      if (!isSelf && !q.answer) continue;
      iter++;
      const prefix = q.from_id === ctx.msg.FromId ? 'Вы спросили: ' : '';
      if (q.answer) text += `№${q.id}. ${prefix}'${q.question}'. Ответ: '${q.answer}'.<br>`;
      else text += `№${q.id}. ${prefix}'${q.question}'. Не отвечен..<br>`;
      if (iter >= 10) break;
    }
    if (iter === 0) return ctx.reply('Вопросов нет.');
    await ctx.reply(text);
    return true;
  },

  async report(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'report'))) return false;
    let args = [...ctx.args];
    let category = 'Общее';
    if (args[0]) {
      const m = args[0].match(/^#(.{1,30})$/);
      if (m) { category = m[1]; args.shift(); }
      else if (/^[^.!?]{1,30}:$/.test(args[0])) { category = args[0].slice(0, -1); args.shift(); }
    }
    const text = args.join(' ').trim();
    const atts = extractReportAttachments(ctx.msg);
    if (!text && !atts.length) return ctx.reply(CommandsHelp.report);
    const acc = db.account(ctx.msg.FromId);
    if (acc.ban_report) return ctx.reply('Доступ к отправке тикетов ограничен администратором.');

    let r = db.reportByFrom(ctx.msg.FromId, ctx.msg.PeerId);
    const isNew = !r;
    const id = r ? r.id : db.reportCreate(ctx.msg.FromId, ctx.msg.PeerId, category);
    const msgId = db.reportAddMessage(id, ctx.msg.FromId, text || '[вложение]', false, atts.length ? 1 : 0);
    for (const a of atts) db.reportAttachmentAdd(ctx.msg.PeerId, id, msgId, ctx.msg.FromId, a.info);
    db.exec(`UPDATE reports SET last_activity = @d WHERE id = @id`, { d: nowStr(), id });

    // Уведомление агентам поддержки
    try {
      const names = await api.getNames([ctx.msg.FromId]);
      const who = api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователь');
      const admins = new Set(config.owners);
      for (const a of db.adminsAll()) {
        if (a.access_reports || a.access_answer || a.staff_role !== 'agent') admins.add(a.user_id);
      }
      const attach = atts.map(a => a.attach).filter(Boolean).join(',');
      const notifyText = isNew
        ? `📩 Новый тикет #${id} [${category}] от ${who}<br><br>${text || '[вложение]'}`
        : `📨 Дополнение к тикету #${id} от ${who}<br><br>${text || '[вложение]'}`;
      const targets = r?.worker ? [r.worker] : [...admins];
      for (const uid of targets) {
        if (!uid || uid === ctx.msg.FromId) continue;
        await api.sendMessage(uid, notifyText, attach ? { attachment: attach } : {}).catch(() => {});
      }
    } catch (e) {
      console.error('[REPORT NOTIFY]', e.message);
    }

    await ctx.reply(r
      ? `Ваш тикет #${id} обновлён (${category}). Ожидайте ответа администратора.`
      : `Ваш тикет #${id} создан [${category}]. Ожидайте ответа администратора.`);
    return true;
  },

  async checkban(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'checkban'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    const target = targetStr ? Number(targetStr) : ctx.msg.FromId;
    const ban = db.getBan(ctx.msg.PeerId, target);
    const sys = db.botBan(target);
    const lines = [];
    if (ban) {
      lines.push(`Блокировка в беседе: да<br>Причина: ${ban.reason || 'не указана'}<br>Срок: ${ban.date_unban ? 'до ' + formatDate(ban.date_unban) : 'перманентно'}`);
    } else {
      lines.push('Блокировка в беседе: нет');
    }
    if (sys) {
      lines.push(`Блокировка бота: да (тип ${sys.type_ban})<br>Причина: ${sys.reason || 'не указана'}<br>Срок: ${sys.date_unban ? 'до ' + formatDate(sys.date_unban) : 'перманентно'}`);
    } else {
      lines.push('Блокировка бота: нет');
    }
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, target)}<br><br>${lines.join('<br>')}`);
    return true;
  },

  async markrep(ctx) {
    const [idStr, markStr] = ctx.args;
    const id = parseInt(idStr);
    const mark = Math.max(0, Math.min(5, parseInt(markStr) || 0));
    if (!id) return ctx.reply('Поставьте оценку.');
    const r = db.reportById(id);
    if (!r) return true;
    if (r.from_id !== ctx.msg.FromId) return true;
    if (r.closed !== 1) return ctx.reply('Тикет ещё не закрыт.');
    if (r.mark !== -1) return ctx.reply('Тикет уже оценён.');
    db.reportSetMark(id, mark);
    if (r.worker) db.adminAddMark(r.worker, mark);
    await ctx.reply(`[id${r.from_id}|Вы] оценили тикет #${r.id}.`);
    return true;
  },

  async обнять(ctx) { return rpCommand(ctx, 'обнял(а)'); },
  async obnyat(ctx) { return rpCommand(ctx, 'обнял(а)'); },
  async поцеловать(ctx) { return rpCommand(ctx, 'поцеловал(а)'); },
  async kiss(ctx) { return rpCommand(ctx, 'поцеловал(а)'); },
  async minet(ctx) { return rpCommand(ctx, 'сделал(а) минет'); },
  async iznas(ctx) { return rpCommand(ctx, 'надругался(ась) над'); },

  async try(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'try'))) return false;
    const action = ctx.args.join(' ');
    if (!action) return ctx.reply(CommandsHelp.try);
    const result = Math.random() < 0.5 ? 'неудачно' : 'удачно';
    const nick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    await ctx.reply(`${nick} решил испытать удачу.<br>Действие: ${action}<br>Результат: ${result}`);
    return true;
  },
};

function extractReportAttachments(msg) {
  const res = [];
  for (const a of (msg.Attachments || [])) {
    if (a.type === 'photo' && a.photo) {
      const p = a.photo;
      res.push({
        info: {
          type: 'photo', access_key: p.access_key || null, photo_id: p.id,
          photo_album_id: p.album_id || null, photo_owner_id: p.owner_id || null,
          photo_user_id: p.user_id || null, photo_text: p.text || 'Фото'
        },
        attach: `photo${p.owner_id}_${p.id}${p.access_key ? '_' + p.access_key : ''}`
      });
    } else if (a.type === 'doc' && a.doc) {
      res.push({ info: { type: 'doc', photo_text: a.doc.title || 'Документ' }, attach: `doc${a.doc.owner_id}_${a.doc.id}` });
    } else if (a.type === 'audio' && a.audio) {
      res.push({ info: { type: 'audio', photo_text: a.audio.title || 'Аудио' }, attach: `audio${a.audio.owner_id}_${a.audio.id}` });
    } else if (a.type === 'video' && a.video) {
      res.push({ info: { type: 'video', photo_text: a.video.title || 'Видео' }, attach: `video${a.video.owner_id}_${a.video.id}` });
    } else if (a.type === 'audio_message' && a.audio_message) {
      res.push({ info: { type: 'audio_message', photo_text: 'Голосовое сообщение' }, attach: `audio_message${a.audio_message.owner_id}_${a.audio_message.id}` });
    }
  }
  return res;
}

async function rpCommand(ctx, verb) {
  const [targetStr] = await getArguments(ctx.msg, ['id']);
  if (!targetStr) return ctx.reply(`Укажите получателя.`);
  const target = Number(targetStr);
  const fromNames = await api.getNames([ctx.msg.FromId]);
  const toNames = await api.getNames([target]);
  const from = fromNames[ctx.msg.FromId] || 'Пользователь';
  const to = toNames[target] || 'Пользователь';
  await ctx.reply(`${from} ${verb} ${to}`);
  return true;
}

export async function handle(ctx) {
  if (cmds[ctx.command]) {
    await cmds[ctx.command](ctx);
    return true;
  }
  return false;
}