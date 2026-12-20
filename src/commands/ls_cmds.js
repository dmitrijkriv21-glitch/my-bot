import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { cache } from '../core/cache.js';
import { formatMoney, formatEuro, formatDoll, parseMoney, nowStr, addDays, formatDate } from '../core/utils.js';
import { CommandsHelp, AnalogsCommands } from '../data/commandsList.js';
import { getMenu, setMenu, MENU } from '../core/menu.js';
import {
  STAFF_ROLES, STAFF_ROLE_ORDER, STAFF_DEFAULTS,
  getStaffLevel, getStaffInfo
} from '../data/staffRoles.js';

const LS_ALIAS_MAP = (() => {
  const map = new Map();
  for (const [canonical, aliases] of Object.entries(AnalogsCommands)) {
    map.set(canonical.toLowerCase(), canonical);
    for (const a of aliases.split('/')) {
      const low = a.trim().toLowerCase();
      if (low) map.set(low, canonical);
    }
  }
  return map;
})();

function resolveLSCommand(raw) {
  const low = (raw || '').toLowerCase();
  return LS_ALIAS_MAP.get(low) || low;
}

// Цель команды: из reply-сообщения или из первого аргумента
async function targetAndRest(ctx) {
  if (ctx.msg.ReplyMessage?.from_id) {
    return { target: ctx.msg.ReplyMessage.from_id, rest: ctx.args };
  }
  const [targetStr, ...rest] = ctx.args;
  if (!targetStr) return { target: null, rest };
  return { target: await api.resolveId(targetStr), rest };
}

// ================ Проверки доступа ================
function isOwner(userId) {
  return config.owners.includes(userId);
}

function isSysAdmin(userId) {
  if (isOwner(userId)) return true;
  const adm = db.admin(userId);
  if (!adm) return false;
  return getStaffLevel(adm.staff_role) >= 70;
}

function hasAccess(userId, accessField) {
  if (isOwner(userId)) return true;
  const adm = db.admin(userId);
  if (!adm) return false;
  if (adm[accessField] === 1) return true;
  return getStaffLevel(adm.staff_role) >= 60;
}

function canManageStaff(userId) {
  if (isOwner(userId)) return true;
  const adm = db.admin(userId);
  if (!adm) return false;
  return getStaffLevel(adm.staff_role) >= 80;
}

function canAssignRole(userId, targetRoleCode) {
  if (isOwner(userId)) return true;
  const adm = db.admin(userId);
  if (!adm) return false;
  return getStaffLevel(adm.staff_role) > getStaffLevel(targetRoleCode);
}

// ================ Роутер ================
export async function handleLS(msg) {
  const a = db.account(msg.FromId);
  if (a.accept_ls != 1) db.setAccount(msg.FromId, { accept_ls: 1 });

  const isOwnerUser = config.owners.includes(msg.FromId);
  const adm = db.admin(msg.FromId);

  if (msg.IsChat && !isOwnerUser && !adm) return false;

  if (!msg.IsChat && !isOwnerUser && !adm) {
    await api.sendMessage(msg.PeerId, '❓ Для использования команд перейдите в беседу.', {
      replyTo: msg.ConversationMessageId,
    });
    return true;
  }

  const prefix = (msg.Text || ' ')[0];
  if (!config.prefixes.includes(prefix)) return false;

  const parts = msg.Text.slice(1).trim().split(/\s+/);
  const command = resolveLSCommand((parts.shift() || '').toLowerCase());
  if (!command) return false;

  const ctx = {
    msg, args: parts, command,
    reply: (text, opts = {}) => api.sendMessage(msg.PeerId, text, {
      ...opts,
      replyTo: opts.replyTo ?? msg.ConversationMessageId,
    }),
  };

  const map = {
    // ── Деньги ──────────────────────────────────────────
    giverub: cmdGiveRub, givemoney: cmdGiveRub,
    syseuro: cmdGiveEuro, giveeuro: cmdGiveEuro,
    givevip: cmdGiveVip,

    // ── Бан бота ────────────────────────────────────────
    sysban: cmdSysBan, sysunban: cmdSysUnban,

    // ── Инфа ────────────────────────────────────────────
    sysinfo: cmdSysInfo,

    // ── Тикеты ──────────────────────────────────────────
    reports: cmdReports,
    getreport: cmdGetReport,
    getdialog: cmdGetDialog,
    openreport: cmdOpenReport,
    closereport: cmdCloseReport,
    answer: cmdAnswer,
    markrep: cmdMarkrep,
    banreport: cmdBanReport,
    unbanreport: cmdUnbanReport,

    // ── Агенты ──────────────────────────────────────────
    sysadmins: cmdSysAdmins,
    botadmins: cmdSysAdmins,
    stafflist: cmdSysAdmins,
    состав: cmdSysAdmins,
    sponsors: cmdSponsors,
    agent: cmdAgent,
    sysagent: cmdAgent,
    sys_give: cmdSysGive,
    setstaff: cmdSetStaff,
    removestaff: cmdRemoveStaff,
    staffrole: cmdStaffRole,
    giveagent:       (c) => cmdAssignRole(c, 'agent'),
    givesenior:      (c) => cmdAssignRole(c, 'senior_agent'),
    givedepcurator:  (c) => cmdAssignRole(c, 'dep_curator'),
    givecurator:     (c) => cmdAssignRole(c, 'curator'),
    givedephead:     (c) => cmdAssignRole(c, 'dep_head'),
    givehead:        (c) => cmdAssignRole(c, 'head'),
    givedepdirector: (c) => cmdAssignRole(c, 'dep_director'),
    givedirector:    (c) => cmdAssignRole(c, 'director'),
    giveceo:         (c) => cmdAssignRole(c, 'ceo'),

    // ── Рассылка ────────────────────────────────────────
    spam: cmdSpam, рассылка: cmdSpam,

    // ── Онлайн-проверка ────────────────────────────────
    check: cmdCheck, uncheck: cmdUncheck,

    // ── Квесты ──────────────────────────────────────────
    quest: cmdQuest,
    work: cmdWork,
    sys_work: cmdSysWork,
    closepeer: cmdClosePeer,
    closecomm: cmdCloseComm,
    closequest: cmdCloseQuest,
    infoquest: cmdInfoQuest,

    // ── Сервис ──────────────────────────────────────────
    getinvite: cmdGetInvite,
    getbotstats: cmdGetStats,
    async: cmdAsync,
    settoken: cmdSetToken,
    stickers: cmdStickers,

    // ── Системные роли в беседе ────────────────────────
    ahelp: cmdAhelp,
    sysrole: cmdSysrole,
    gsysrole: cmdGsysrole,
  };

  if (map[command]) {
    await map[command](ctx);
    return true;
  }
  return false;
}

// ================ СИСТЕМНЫЕ РОЛИ STAFF ================
async function cmdAssignRole(ctx, roleCode) {
  if (!canManageStaff(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');

  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply(`Использование: /${ctx.command} [ID/ссылка]`);

  if (!canAssignRole(ctx.msg.FromId, roleCode)) {
    const info = getStaffInfo(roleCode);
    return ctx.reply(`Вы не можете назначать должность «${info.name}» - она выше или равна вашей.`);
  }

  const info = STAFF_ROLES[roleCode];
  const exists = db.admin(target);
  if (!exists) {
    db.adminReg(target, ctx.msg.FromId, roleCode);
  } else {
    db.adminSetStaffRole(target, roleCode);
  }

  const accessFields = ['access_sysinfo','access_answer','access_banreport','access_closed',
    'access_reports','access_give','access_sysban','access_sysunban','access_sysrole',
    'access_givevip','access_givemoney','access_fakecmd','access_getbotstats','access_spam',
    'access_getquest','access_unbanreport'];
  for (const f of accessFields) db.adminSetField(target, f, 0);
  const defaults = STAFF_DEFAULTS[roleCode] || {};
  for (const [field, val] of Object.entries(defaults)) db.adminSetField(target, field, val);

  const names = await api.getNames([ctx.msg.FromId, target]);
  await ctx.reply(
    `${api.mention(target, names[target] || 'Пользователь')} назначен на должность<br>` +
    `«${info.name}» (уровень ${info.level}).<br><br>` +
    `Назначил: ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Админ')}`
  );
}

async function cmdSetStaff(ctx) {
  const { target, rest } = await targetAndRest(ctx);
  const roleCode = rest[0];
  if (!target || !roleCode) {
    return ctx.reply(
      'Использование: /setstaff [ID] [роль]<br><br>' +
      'Роли: ' + STAFF_ROLE_ORDER.slice(1).map(r => STAFF_ROLES[r].name).join(', ')
    );
  }
  if (!STAFF_ROLES[roleCode] || roleCode === 'none')
    return ctx.reply('Неизвестная роль. Доступно: ' + STAFF_ROLE_ORDER.slice(1).join(', '));
  return cmdAssignRole({ ...ctx, args: [String(target)] }, roleCode);
}

async function cmdRemoveStaff(ctx) {
  if (!canManageStaff(ctx.msg.FromId)) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply('Использование: /removestaff [ID/ссылка]');
  const adm = db.admin(target);
  if (!adm) return ctx.reply('Пользователь не в команде.');

  if (!isOwner(ctx.msg.FromId)) {
    const my = db.admin(ctx.msg.FromId);
    if (!my || getStaffLevel(my.staff_role) <= getStaffLevel(adm.staff_role))
      return ctx.reply('Вы не можете снять роль выше или равную вашей.');
  }

  db.adminRemove(target);
  const names = await api.getNames([ctx.msg.FromId, target]);
  await ctx.reply(
    `${api.mention(target, names[target] || 'Пользователь')} лишён прав агента.<br>` +
    `Снял: ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Админ')}`
  );
}

async function cmdStaffRole(ctx) {
  let target = ctx.msg.ReplyMessage?.from_id || 0;
  if (!target) {
    const [targetStr] = ctx.args;
    target = targetStr ? await api.resolveId(targetStr) : ctx.msg.FromId;
  }
  if (!target) return ctx.reply('Укажите ID.');

  const adm = db.admin(target);
  if (!adm) return ctx.reply('Пользователь не в команде поддержки.');

  const info = getStaffInfo(adm.staff_role);
  const names = await api.getNames([target]);
  await ctx.reply(
    `${api.mention(target, names[target] || 'Пользователь')}<br>` +
    `Должность: ${info.name}<br>` +
    `Уровень: ${info.level}<br>` +
    `Ответов: ${adm.answers}<br>` +
    `Баллов: ${adm.marks}<br>` +
    `Добавлен: ${formatDate(adm.date_add)}`
  );
}

async function cmdSysAdmins(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_reports') && !isOwner(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');

  const allStaff = db.adminsAll();

  const byRole = {};
  for (const s of allStaff) {
    if (!s.staff_role || s.staff_role === 'none') continue;
    if (!byRole[s.staff_role]) byRole[s.staff_role] = [];
    byRole[s.staff_role].push(s);
  }

  const allIds = new Set();
  for (const s of allStaff) allIds.add(s.user_id);
  for (const ownerId of config.owners) allIds.add(ownerId);

  const names = await api.getNames([...allIds]);

  const ownersSet = new Set([...config.owners]);
  if (byRole.ceo) for (const s of byRole.ceo) ownersSet.add(s.user_id);

  const ownerMentions = [...ownersSet].map(id => {
    const nick = names[id] || `Пользователь ${id}`;
    return `[id${id}|${nick}]`;
  });

  const roles = [
    { code: 'director',     name: 'Директор' },
    { code: 'dep_director', name: 'Заместитель Директора' },
    { code: 'head',         name: 'Руководитель' },
    { code: 'dep_head',     name: 'Заместитель Руководителя' },
    { code: 'curator',      name: 'Куратор Агентов Поддержки' },
    { code: 'dep_curator',  name: 'Заместитель Куратора' },
    { code: 'senior_agent', name: 'Старший Агент Поддержки' },
    { code: 'agent',        name: 'Агент Поддержки' },
  ];

  let text = `Генеральный Директор - ${ownerMentions.join(', ') || 'Отсутствует'}\n\n`;

  for (const role of roles) {
    const members = byRole[role.code] || [];
    text += `${role.name}:\n`;
    if (!members.length) {
      text += `Отсутствуют\n\n`;
    } else {
      for (const s of members) {
        const nick = names[s.user_id] || `Пользователь ${s.user_id}`;
        text += `[id${s.user_id}|${nick}]\n`;
      }
      text += `\n`;
    }
  }

  text = text.trim();

  if (text.length > 4000) {
    const parts = text.split('\n\n');
    let buf = '';
    for (const part of parts) {
      if ((buf + part + '\n\n').length > 4000) {
        await ctx.reply(buf.trim());
        buf = '';
      }
      buf += part + '\n\n';
    }
    if (buf.trim()) await ctx.reply(buf.trim());
  } else {
    await ctx.reply(text);
  }
  return true;
}

// ================ ДЕНЬГИ ================
async function cmdGiveRub(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_givemoney')) return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const sumArg = rest[0];
  if (!target) return ctx.reply(CommandsHelp.givemoney);
  const amount = parseMoney(sumArg);
  if (amount === 0) return ctx.reply(CommandsHelp.givemoney);

  const a = db.account(target);
  const newBal = a.rubs + amount;
  db.setAccount(target, { rubs: newBal });
  db.log(0, 14, ctx.msg.FromId, target, 'установил рубли', String(amount));
  const name = await api.getUser(target);
  await ctx.reply(`${api.mention(target, name)} - новый баланс: «${formatMoney(newBal)}».<br><br>Предыдущий: «${formatMoney(a.rubs)}»`);
}

async function cmdGiveEuro(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_givemoney')) return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const sumArg = rest[0];
  if (!target) return ctx.reply(CommandsHelp.givemoney);
  const amount = parseMoney(sumArg);
  if (amount === 0) return ctx.reply(CommandsHelp.givemoney);

  const a = db.account(target);
  const newBal = a.euros + amount;
  db.setAccount(target, { euros: newBal });
  const name = await api.getUser(target);
  await ctx.reply(`${api.mention(target, name)} - новый баланс: «${formatMoney(newBal).replace('₽', '€')}».<br><br>Предыдущий: «${formatMoney(a.euros).replace('₽', '€')}»`);
}

async function cmdGiveVip(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_givevip')) return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const daysStr = rest[0];
  if (!target) return ctx.reply(CommandsHelp.givevip);
  const days = parseInt(daysStr);
  if (isNaN(days)) return ctx.reply(CommandsHelp.givevip);

  const wasVip = db.userIsVip(target);
  const a = db.account(target);
  let newVipType = 1;
  if (wasVip && a.vip_type > 0 && a.vip_type < 20) newVipType = a.vip_type + 1;
  let vipTime = null, timeText = 'перманентно';

  if (days === 0) {
    db.setAccount(target, { vip_type: 0, vip: null });
    return ctx.reply('VIP снят.');
  } else if (days < 600 && days > 0) {
    vipTime = addDays(days);
    timeText = formatDate(vipTime);
  }
  db.setAccount(target, { vip_type: newVipType, vip: vipTime });

  const names = await api.getNames([ctx.msg.FromId, target]);
  await ctx.reply(
    `${api.mention(target, names[target] || 'Пользователь')} получил VIP ${newVipType}. До: ${timeText}<br><br>Выдал: ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Админ')}`
  );
}

// ================ БАН БОТА ================
async function cmdSysBan(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_sysban')) return ctx.reply('Нет доступа.');
  const { target, rest: tail } = await targetAndRest(ctx);
  const [typeStr, ...rest] = tail;
  if (!target) return ctx.reply(CommandsHelp.sysban);

  const type = parseInt(typeStr) || 1;
  let days = 0, reason = 'не указана.';
  if (rest.length) {
    if (/^\d+$/.test(rest[0])) {
      days = parseInt(rest[0]);
      if (days >= 365) days = 0;
      reason = rest.slice(1).join(' ') || 'не указана.';
    } else reason = rest.join(' ');
  }

  const until = days > 0 ? addDays(days) : null;
  db.addBotBan(target, type, ctx.msg.FromId, reason, until);

  const nick = (await api.getNames([ctx.msg.FromId]))[ctx.msg.FromId] || 'Админ';
  const tnick = (await api.getNames([target]))[target] || 'Пользователь';
  const kb = api.keyboard([[{ label: 'Разблокировать', command: `sysunban id${target}`, color: 'positive' }]]);
  await ctx.reply(
    `${api.mention(ctx.msg.FromId, nick)} заблокировал ${api.mention(target, tnick)}<br><br>Срок: ${until || 'перманентно'}<br>Причина: ${reason}`,
    { keyboard: kb }
  );
}

async function cmdSysUnban(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_sysunban')) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply(CommandsHelp.sysunban);
  db.removeBotBan(target);
  const names = await api.getNames([ctx.msg.FromId, target]);
  await ctx.reply(`${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Админ')} разблокировал ${api.mention(target, names[target] || 'Пользователь')}`);
}

// ================ SYSINFO ================
async function cmdSysInfo(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_sysinfo')) return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const tabStr = rest[0];
  if (!target) return ctx.reply(CommandsHelp.sysinfo);

  const ban = db.botBan(target);
  const names = await api.getNames([target]);
  const nick = names[target] || 'Пользователь';

  const targetIdStr = target < 0 ? `club${String(target).slice(1)}` : `id${target}`;
  const helpText =
    '1 - информация о блокировках<br>' +
    '2 - беседы, в которых пользователь является владельцем<br>' +
    '3 - беседы, в которых пользователь есть на данный момент<br>' +
    '4 - беседы, в которых пользователь был ранее<br>' +
    '5 - все беседы, в которых когда-либо был или есть пользователь<br>' +
    '6 - последние действия с пользователем (логи)';

  const tab = parseInt(tabStr);

  if (!tab) {
    const kb = api.keyboard([
      [
        { label: '1', command: `sysinfo ${targetIdStr} 1`, color: 'positive' },
        { label: '2', command: `sysinfo ${targetIdStr} 2`, color: 'primary' },
        { label: '3', command: `sysinfo ${targetIdStr} 3`, color: 'primary' }
      ],
      [
        { label: '4', command: `sysinfo ${targetIdStr} 4`, color: 'secondary' },
        { label: '5', command: `sysinfo ${targetIdStr} 5`, color: 'negative' },
        { label: '6', command: `sysinfo ${targetIdStr} 6`, color: 'negative' }
      ]
    ]);
    return ctx.reply('Используйте тип.<br>' + helpText, { keyboard: kb });
  }

  const nameUser = `${nick} (${targetIdStr})`;

  if (tab === 1) {
    let sysbanText = 'не заблокирован.';
    if (ban && ban.user_id) {
      let who = 'модератором.';
      if (db.admin(ban.banned_by)) {
        const admInfo = db.admin(ban.banned_by);
        who = `Администратором #${admInfo.id}.`;
      } else if (config.owners.includes(ban.banned_by)) {
        who = 'Владельцем бота.';
      }
      const timeBan = ban.date_unban ? formatDate(ban.date_unban) : 'перманентно';
      sysbanText = `заблокирован ${who}<br>Окончание блокировки: ${timeBan}<br>Комментарий: ${ban.reason || '-'}<br>`;
    }

    let text = `${nameUser}.<br><br>Информация о блокировке бота:<br>${sysbanText}<br>`;
    const data = db.all(`SELECT * FROM bans WHERE user_id = @u`, { u: target });
    if (!data.length) {
      text += 'Указанный пользователь не заблокирован ни в одной из бесед.<br><br>' + helpText;
      const kb = api.keyboard([[{ label: '1', command: `sysinfo ${targetIdStr} 1`, color: 'positive' }, { label: 'CHECKBAN', command: `sysinfo ${targetIdStr} 7`, color: 'positive' }]]);
      return ctx.reply(text, { keyboard: kb });
    }
    text += `📝 Указанный пользователь заблокирован в '${data.length}' беседах.<br><br>${helpText}`;
    const kb = api.keyboard([
      [{ label: '1', command: `sysinfo ${targetIdStr} 1`, color: 'positive' }, { label: 'CHECKBAN', command: `sysinfo ${targetIdStr} 7`, color: 'positive' }],
      [{ label: '2', command: `sysinfo ${targetIdStr} 2`, color: 'primary' }, { label: '3', command: `sysinfo ${targetIdStr} 3`, color: 'primary' }],
      [{ label: '4', command: `sysinfo ${targetIdStr} 4`, color: 'secondary' }, { label: '5', command: `sysinfo ${targetIdStr} 5`, color: 'negative' }, { label: '6', command: `sysinfo ${targetIdStr} 6`, color: 'negative' }]
    ]);
    return ctx.reply(text, { keyboard: kb });
  }

  if (tab === 2) {
    let text = `${nameUser}.<br>`;
    const peersList = db.all(`SELECT * FROM peers WHERE owner = @o`, { o: target });
    if (!peersList.length) {
      text += 'Указанный пользователь не является создателем бесед.<br><br>' + helpText;
      return ctx.reply(text);
    }
    let i = 0;
    for (const p of peersList) {
      i++;
      const activeText = p.active === 0 ? 'неактивна' : 'активна';
      text += `${i}. '${p.title || 'Без названия'}' - ${activeText} (${p.current_members || 0} участников).<br>`;
    }
    text += '<br><br>' + helpText;
    return ctx.reply(text);
  }

  if (tab === 3) {
    let text = `${nameUser}.<br>`;
    const peersList = db.all(`SELECT * FROM peer_members WHERE user_id = @u`, { u: target });
    const activePeers = peersList.filter(pm => pm.leave_peer === 0);
    if (!activePeers.length) {
      text += 'Указанный пользователь не состоит ни в одной беседе.<br><br>' + helpText;
      return ctx.reply(text);
    }
    let i = 0;
    for (const pm of activePeers) {
      const p = db.peer(pm.peer_id);
      i++;
      const activeText = p.active === 0 ? 'неактивна' : 'активна';
      let ownerText = '-';
      if (p.owner) {
        const ownerNames = await api.getNames([p.owner]);
        ownerText = api.mention(p.owner, ownerNames[p.owner] || 'Пользователь');
      }
      text += `${i}. '${p.title || 'Без названия'}' - ${activeText} (${p.current_members || 0} участников). Владелец: ${ownerText}<br>`;
    }
    text += '<br><br>' + helpText;
    return ctx.reply(text);
  }

  if (tab === 4) {
    let text = `${nameUser}.<br>`;
    const peersList = db.all(`SELECT * FROM peer_members WHERE user_id = @u`, { u: target });
    const leftPeers = peersList.filter(pm => pm.leave_peer === 1);
    if (!leftPeers.length) {
      text += 'Указанный пользователь не состоит ни в одной беседе.<br><br>' + helpText;
      return ctx.reply(text);
    }
    let i = 0;
    for (const pm of leftPeers) {
      const p = db.peer(pm.peer_id);
      i++;
      const activeText = p.active === 0 ? 'неактивна' : 'активна';
      let ownerText = '-';
      if (p.owner) {
        const ownerNames = await api.getNames([p.owner]);
        ownerText = api.mention(p.owner, ownerNames[p.owner] || 'Пользователь');
      }
      text += `${i}. '${p.title || 'Без названия'}' - ${activeText} (${p.current_members || 0} участников). Владелец: ${ownerText}<br>`;
    }
    text += '<br><br>' + helpText;
    return ctx.reply(text);
  }

  if (tab === 5) {
    let text = `${nameUser}.<br>`;
    const peersList = db.all(`SELECT * FROM peer_members WHERE user_id = @u`, { u: target });
    if (!peersList.length) {
      text += 'Указанный пользователь не состоит ни в одной беседе.<br><br>' + helpText;
      return ctx.reply(text);
    }
    let i = 0;
    for (const pm of peersList) {
      const p = db.peer(pm.peer_id);
      i++;
      const activeText = p.active === 0 ? 'неактивна' : 'активна';
      const leaveText = pm.leave_peer === 1 ? ' Не в беседе.' : '';
      let ownerText = '-';
      if (p.owner) {
        const ownerNames = await api.getNames([p.owner]);
        ownerText = api.mention(p.owner, ownerNames[p.owner] || 'Пользователь');
      }
      text += `${i}. '${p.title || 'Без названия'}' - ${activeText} (${p.current_members || 0} участников).${leaveText} Владелец: ${ownerText}<br>`;
    }
    text += '<br><br>' + helpText;
    return ctx.reply(text);
  }

  if (tab === 6) {
    let text = `${nameUser}.<br>`;
    const logs = db.all(`SELECT * FROM logs WHERE user_id = @u OR target_id = @u ORDER BY id DESC LIMIT 25`, { u: target });
    if (!logs.length) {
      text += 'К сожалению, нет последних действий пользователя.<br><br>' + helpText;
      return ctx.reply(text);
    }

    const userIds = new Set([target]);
    logs.forEach(l => { userIds.add(l.user_id); if (l.target_id) userIds.add(l.target_id); });
    const names2 = await api.getNames([...userIds]);

    text = 'Список последних действий пользователя:<br><br>';
    let i = 1;
    for (const l of logs) {
      text += `${i}. ${api.mention(l.user_id, names2[l.user_id] || 'Пользователь')} ${l.text}`;
      if (l.target_id) text += ` ${api.mention(l.target_id, names2[l.target_id] || 'Пользователь')}`;
      text += '<br>';
      i++;
    }
    text += '<br>Вы можете запросить лог последних 250-и действий с полной информацией по кнопке ниже.<br><br>';
    const kb = api.keyboard([
      [{ label: '1', command: `sysinfo ${targetIdStr} 1`, color: 'positive' }, { label: '6', command: `sysinfo ${targetIdStr} 6`, color: 'negative' }],
      [{ label: 'FULLLOG', command: `sysinfo ${targetIdStr} 8`, color: 'negative' }]
    ]);
    return ctx.reply(text + '<br><br>' + helpText, { keyboard: kb });
  }

  if (tab === 7) {
    let text = '';
    const data = db.all(`SELECT * FROM bans WHERE user_id = @u`, { u: target });
    if (!data.length) {
      return ctx.reply(`${nameUser}.<br>Указанный пользователь не заблокирован ни в одной из бесед.<br><br>${helpText}`);
    }
    text += `${nameUser}.<br>Список бесед, в которых имеется блокировка:<br><br>`;
    let i = 0;
    for (const item of data) {
      i++;
      try {
        const p = db.peer(item.peer_id);
        const activeText = p.active === 0 ? 'нет' : 'да';
        const peerName = p.title || '-';
        const peerIdText = p.peer_id - 2_000_000_000;
        let ownerText = '-';
        if (p.owner) {
          const ownerNames = await api.getNames([p.owner]);
          ownerText = api.mention(p.owner, ownerNames[p.owner] || 'Пользователь');
        }
        let bannerText = '-';
        if (item.admin_id) {
          const bannerNames = await api.getNames([item.admin_id]);
          bannerText = api.mention(item.admin_id, bannerNames[item.admin_id] || 'Пользователь');
        }
        const dateText = item.date_unban ? 'до ' + formatDate(item.date_unban) : 'перманентно';
        const reasonText = item.reason || '-';
        text += `${peerIdText}. Название: '${peerName}'. Владелец: ${ownerText}. Активна: ${activeText}. Заблокировал: ${bannerText}. Срок: ${dateText}. Причина: ${reasonText}<br><br>`;
      } catch {
        continue;
      }
    }
    text += `<br>📝 Указанный пользователь заблокирован в '${i}' беседах.<br>${helpText}`;
    return ctx.reply(text);
  }

  if (tab === 8) {
    const namesOne = await api.getNames([ctx.msg.FromId]);
    const nameAdmin = namesOne[ctx.msg.FromId] || 'Админ';
    const namesAbl = await api.getNames([target]);
    const TargetNameUser = namesAbl[target] || 'Пользователь';

    let text = `Полный отчёт для ${nameAdmin} о ${TargetNameUser} за ${new Date().toLocaleString('ru-RU')}.\n\n`;
    const logs = db.all(`SELECT * FROM logs WHERE user_id = @u OR target_id = @u ORDER BY id DESC LIMIT 250`, { u: target });
    if (!logs.length) text += 'Последние 250 событий не найдены.';
    else {
      const userIds = new Set([target]);
      logs.forEach(l => { userIds.add(l.user_id); if (l.target_id) userIds.add(l.target_id); });
      const names2 = await api.getNames([...userIds]);
      text += 'Список последних действий пользователя:\n\n';
      for (const l of logs) {
        const dateSob = l.date_log ? new Date(l.date_log.replace(' ', 'T')).toLocaleString('ru-RU') : '-';
        const userOne = api.mention(l.user_id, names2[l.user_id] || 'Пользователь');
        const userTwo = l.target_id ? api.mention(l.target_id, names2[l.target_id] || 'Пользователь') : '-';
        const typeName = l.type === 2 ? 'активировал конференцию' : l.text;
        const kfId = l.peer_id > 2_000_000_000 ? l.peer_id - 2_000_000_000 : l.peer_id;
        text += `Событие ${dateSob}:\n\t\tПользователь: ${userOne}\n\t\tПрименил к: ${userTwo}\n\t\tТип: ${typeName}\n\t\tИнформация 1: ${l.data1 || '-'}\n\t\tИнформация 2: ${l.data2 || '-'}\n\t\tID беседы: ${kfId}\n\n`;
      }
      text += `\n\n\nОтправка любой информации из этого отчёта, либо отправка ссылки на этот отчёт - влечёт наказание в виде блокировки бота (sysban с типом 1).`;
    }

    await ctx.reply('Подготовка отчета может занять некоторое время. В личные сообщения от бота Вам придет ссылка на результат.');
    const randName = `log${ctx.msg.FromId}-${Math.floor(Math.random() * 900_000_000) + 300_000}.txt`;
    try {
      const fs = await import('fs');
      fs.writeFileSync(`./${randName}`, text, 'utf8');
      await api.sendMessage(ctx.msg.FromId, `Отчёт был подготовлен и сейчас доступен по ссылке: ${randName}`, {
        replyTo: ctx.msg.ConversationMessageId,
      });
    } catch {
      await api.sendMessage(ctx.msg.FromId, 'Ошибка непосредственной записи отчета на диск.', {
        replyTo: ctx.msg.ConversationMessageId,
      });
    }
    return true;
  }

  return ctx.reply(CommandsHelp.sysinfo);
}

// ================ ТИКЕТЫ ================
async function cmdReports(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_reports')) return ctx.reply('Нет доступа.');
  const list = db.reportsOpen(15);
  if (!list.length) return ctx.reply('На данный момент нет открытых тикетов.');
  const names = await api.getNames(list.map(r => r.from_id));
  let text = 'Открытые тикеты:<br><br>';
  list.forEach(r => {
    text += `#${r.id}. [${r.category || 'Общее'}] ${api.mention(r.from_id, names[r.from_id] || 'Пользователь')} | Последняя активность: ${formatDate(r.last_activity)}<br>`;
  });
  text += '<br>Для подробного просмотра тикета используйте команду /getreport';
  await ctx.reply(text);
}

async function cmdGetReport(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_reports')) return ctx.reply('Нет доступа.');
  const id = parseInt(ctx.args[0]);
  if (!id) return ctx.reply(CommandsHelp.getreport);
  const r = db.reportById(id);
  if (!r) return ctx.reply('Введён неправильный ID тикета.');

  const names = await api.getNames([r.from_id]);
  const worker = r.worker ? (await api.getNames([r.worker]))[r.worker] : 'ожидает рассмотрения.';
  const kb = api.keyboard([[
    { label: 'Взять', command: `openreport ${id}`, color: 'positive', type: 'callback' },
    { label: 'Диалог', command: `getdialog ${id}`, color: 'secondary', type: 'callback' },
    { label: 'Закрыть', command: `closereport ${id}`, color: 'negative', type: 'callback' }
  ]]);

  await ctx.reply(
    `Информация о тикете #${id}:<br><br>` +
    `Категория: ${r.category || 'Общее'}<br>` +
    `Отправитель: ${api.mention(r.from_id, names[r.from_id] || 'Пользователь')} (ID: ${r.from_id})<br>` +
    `Конференция: ${r.peer_id}<br>Закрыт? - ${r.closed ? 'да' : 'нет'}<br>` +
    `Рассматривает: ${worker}<br>Последняя активность: ${formatDate(r.last_activity)}<br><br>Посмотреть диалог: /getdialog ${id}`,
    { keyboard: kb }
  );
}

async function cmdGetDialog(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_reports')) return ctx.reply('Нет доступа.');
  const id = parseInt(ctx.args[0]);
  if (!id) return ctx.reply(CommandsHelp.getdialog);
  const r = db.reportById(id);
  if (!r) return ctx.reply('Введён неправильный ID тикета.');

  const msgs = db.reportMessages(id, 10);
  const atts = db.reportAttachments(id);
  let text = `Тикет #${id} [${r.category || 'Общее'}]. Показаны последние 10 сообщений.<br><br>`;
  msgs.reverse().forEach(m => {
    const sender = m.is_worker ? 'Админ' : 'Клиент';
    const mAtts = atts.filter(a => a.report_message_id === m.id);
    let attText = '';
    if (mAtts.length) attText = ' [вложения: ' + mAtts.map(a => a.type === 'photo' ? `фото ${a.photo_id || ''}` : a.type).join(', ') + ']';
    text += `${formatDate(m.date_created)} | ${sender}: ${m.message}${attText}<br>`;
  });

  const kb = api.keyboard([[
    { label: 'Ответить', command: `answer ${id}`, color: 'positive', type: 'callback' },
    { label: 'Закрыть', command: `closereport ${id}`, color: 'negative', type: 'callback' }
  ]]);
  await ctx.reply(text, { keyboard: kb });
}

async function cmdOpenReport(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_answer')) return ctx.reply('Нет доступа.');
  const id = parseInt(ctx.args[0]);
  if (!id) return ctx.reply(CommandsHelp.openreport);
  const r = db.reportById(id);
  if (!r) return ctx.reply('Введён неправильный ID тикета.');
  if (r.closed) return ctx.reply('Данный тикет уже закрыт.');
  if (r.worker) return ctx.reply('Данный тикет уже рассматривает другой администратор.');

  db.reportSetWorker(id, ctx.msg.FromId);
  db.adminAddAnswer(ctx.msg.FromId);
  await ctx.reply(`Тикет #${id} был взят на рассмотрение.<br>Для получения диалога используйте /getdialog ${id}`);
  await api.sendMessage(r.peer_id,
    `[id${r.from_id}|Ваш] тикет #${id} был взят на рассмотрение Администратором.<br><br>Ответ на тикет придёт в эту беседу как только Администратор ответит на него.`,
    { disable_mentions: false }
  );
}

async function cmdCloseReport(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_answer')) return ctx.reply('Нет доступа.');
  const id = parseInt(ctx.args[0]);
  if (!id) return ctx.reply(CommandsHelp.closereport);
  const r = db.reportById(id);
  if (!r) return ctx.reply('Введён неправильный ID тикета.');
  if (r.closed) return ctx.reply('Тикет уже закрыт.');

  db.reportSetClose(id, 1);
  db.reportSetWorker(id, ctx.msg.FromId);
  await ctx.reply(`Тикет #${id} был закрыт.`);

  const kb = api.keyboard([[
    { label: '0', command: `markrep ${id} 0`, color: 'negative', type: 'callback' },
    { label: '1', command: `markrep ${id} 1`, color: 'negative', type: 'callback' },
    { label: '2', command: `markrep ${id} 2`, color: 'negative', type: 'callback' },
    { label: '3', command: `markrep ${id} 3`, color: 'secondary', type: 'callback' },
    { label: '4', command: `markrep ${id} 4`, color: 'primary', type: 'callback' },
    { label: '5', command: `markrep ${id} 5`, color: 'positive', type: 'callback' }
  ]]);
  await api.sendMessage(r.peer_id,
    `[id${r.from_id}|Ваш] тикет #${id} был закрыт Администратором.<br><br>Если у вас остались вопросы - откройте новый тикет командой '/report'.<br><br>Оцените ответ администратора от 1 до 5.`,
    { keyboard: kb, disable_mentions: false }
  );
}

async function cmdAnswer(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_answer')) return ctx.reply('Нет доступа.');
  const id = parseInt(ctx.args[0]);
  if (!id) return ctx.reply(CommandsHelp.answer);
  const r = db.reportById(id);
  if (!r) return ctx.reply('Введён неправильный ID тикета.');
  if (r.worker && r.worker !== ctx.msg.FromId) return ctx.reply('Данный тикет уже рассматривает другой администратор.');
  if (!r.worker) db.reportSetWorker(id, ctx.msg.FromId);

  cache.set(`answer_ticket_${ctx.msg.FromId}`, id, 20);
  setMenu(ctx.msg.FromId, MENU.ADMIN_ANSWER_REPORT);
  await ctx.reply(`Вы перемещены в диалог с пользователем. Все последующие ваши сообщения будут отправлены в диалог тикета.<br><br>Для отмены вам необходимо либо нажать на кнопку, либо ввести команду /exit`);
}

async function cmdMarkrep(ctx) {
  const [idStr, markStr] = ctx.args;
  const id = parseInt(idStr);
  const mark = Math.max(0, Math.min(5, parseInt(markStr) || 0));
  if (!id) return ctx.reply('Поставьте оценку.');

  const r = db.reportById(id);
  if (!r) return;
  if (r.closed !== 1 || r.from_id !== ctx.msg.FromId) {
    if (r.from_id === ctx.msg.FromId) return ctx.reply('Тикет ещё не закрыт.');
    return;
  }
  if (r.mark !== -1) return ctx.reply('Тикет уже оценён.');

  db.reportSetMark(id, mark);
  if (r.worker) db.adminAddMark(r.worker, mark);
  await ctx.reply(`[id${r.from_id}|Вы] оценили тикет #${r.id}.`);
}

async function cmdBanReport(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_banreport')) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply(CommandsHelp.banreport);
  const user = db.account(target);
  if (user.ban_report != 0) return ctx.reply(`Доступ к репорту уже ограничен администратором #${user.ban_report}.`);

  const names = await api.getNames([target]);
  db.setAccount(target, { ban_report: ctx.msg.FromId });
  const kb = api.keyboard([[{ label: 'Отмена', command: `unbanreport id${target}`, color: 'positive', type: 'callback' }]]);
  await ctx.reply(`Доступ к тикетам успешно заблокирован. ${api.mention(target, names[target] || 'Пользователь')} больше не сможет отправлять тикеты.<br>Разблокировать: /unbanreport id${target}`, { keyboard: kb });
}

async function cmdUnbanReport(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_unbanreport')) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply(CommandsHelp.unbanreport);
  const user = db.account(target);
  if (user.ban_report == 0) return ctx.reply('Пользователь уже может отправлять репорты.');

  db.setAccount(target, { ban_report: 0 });
  const names = await api.getNames([target]);
  await ctx.reply(`${api.mention(target, names[target] || 'Пользователь')} теперь сможет отправлять тикеты.`);
}

// ================ ПРОЧЕЕ ================
async function cmdSponsors(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_reports')) return ctx.reply('Нет доступа.');
  const sponsors = db.adminsAll().filter(a => a.admin === 1);
  if (!sponsors.length) return ctx.reply('Спонсоров бота не существует.');
  const names = await api.getNames(sponsors.map(a => a.user_id));
  let text = '🤡 Список Спонсоров:<br><br>';
  sponsors.forEach(a => {
    const until = a.expire ? formatDate(a.expire) : 'перманентно';
    text += `№${a.id} - ${api.mention(a.user_id, names[a.user_id] || 'Пользователь')} | ${until}<br>`;
  });
  text += '<br>Для отображения агентов поддержки введите: /sysadmins.';
  await ctx.reply(text);
}

async function cmdSetToken(ctx) {
  if (!isOwner(ctx.msg.FromId)) return ctx.reply('Нет доступа.');
  const token = ctx.args[0];
  if (!token) return ctx.reply('Укажите токен.');
  db.setAccount(ctx.msg.FromId, { access_token: token });
  await ctx.reply('Токен доступа успешно установлен. Для привязки его к определенной беседе используйте команду !peertoken');
}

async function cmdSpam(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_spam')) return ctx.reply('Нет доступа.');
  const text = ctx.args.join(' ');
  if (!text) return ctx.reply('Укажите текст для рассылки.');
  const peers = db.all(`SELECT peer_id FROM peers WHERE active = 1`);
  let count = 0;
  for (const p of peers) {
    await api.sendMessage(p.peer_id, text).catch(()=>{});
    count++;
    if (count % 50 === 0) await new Promise(r => setTimeout(r, 1000));
  }
  await ctx.reply(`Оповещения были успешно отправлены во все беседы.<br>Всего отправлено в '${count}' бесед`);
}

async function cmdCheck(ctx) {
  if (!isOwner(ctx.msg.FromId)) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply('Укажите ID пользователя.');
  const store = cache.get('users_online_check') || {};
  if (store[target]) return ctx.reply('Пользователь уже находится в списке.');
  store[target] = { id: target, status: '5', peer_id: ctx.msg.PeerId };
  cache.set('users_online_check', store, 600);
  await ctx.reply('Пользователь был добавлен в список.');
}

async function cmdUncheck(ctx) {
  if (!isOwner(ctx.msg.FromId)) return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target) return ctx.reply('Укажите ID пользователя.');
  const store = cache.get('users_online_check') || {};
  if (!store[target]) return ctx.reply('Пользователь не находится в списке.');
  delete store[target];
  cache.set('users_online_check', store, 600);
  await ctx.reply('Пользователь был убран из списка.');
}

// ================ AGENT / SYS_GIVE ================
async function cmdAgent(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_give') && !isOwner(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const action = rest[0];
  if (!target) return ctx.reply(CommandsHelp.sysagent);

  if (!action || action === 'info') {
    const adm = db.admin(target);
    if (!adm) return ctx.reply('Данный пользователь не является частью команды Flux.');

    const info = getStaffInfo(adm.staff_role);
    const flags = [
      ['тикеты', 'access_reports'], ['sysinfo', 'access_sysinfo'],
      ['Закрытые тикеты', 'access_closed'], ['answer', 'access_answer'],
      ['banreport', 'access_banreport'], ['unbanreport', 'access_unbanreport'],
      ['sysban', 'access_sysban'], ['sysunban', 'access_sysunban'],
      ['sysrole', 'access_sysrole'], ['givevip', 'access_givevip'],
      ['givemoney', 'access_givemoney'], ['Фейковые команды', 'access_fakecmd'],
      ['getbotstats', 'access_getbotstats'], ['рассылка', 'access_spam'],
      ['give', 'access_give'], ['quest', 'access_getquest'],
    ];
    let text = `ID: ${adm.id}<br>VK: ${adm.user_id}<br>Должность: ${info.name} (уровень ${info.level})<br><br>Доступ:<br><br>`;
    for (const [label, field] of flags) {
      text += `!${label} - ${adm[field] ? '✅' : '❌'}<br>`;
    }
    const buttons = flags.map(([label, field]) => ({ label: label.split(' ')[0], command: `sys_give id${target} ${field}`, color: adm[field] ? 'positive' : 'negative', type: 'callback' }));
    const rows = [];
    for (let i = 0; i < buttons.length; i += 4) rows.push(buttons.slice(i, i + 4));
    return ctx.reply(text, { keyboard: api.keyboard(rows) });
  }

  if (action === 'add') {
    if (db.admin(target)) return ctx.reply('Данный пользователь уже является частью команды Flux.');
    db.adminReg(target, ctx.msg.FromId, 'agent');
    for (const [field, val] of Object.entries(STAFF_DEFAULTS.agent || {})) db.adminSetField(target, field, val);
    return ctx.reply('Пользователь был добавлен в список агентов.');
  }
  if (action === 'del' || action === 'remove') {
    if (!db.admin(target)) return ctx.reply('Данный пользователь не является частью команды Flux.');
    db.adminRemove(target);
    return ctx.reply('Пользователь был лишен прав агента.');
  }
  return ctx.reply(CommandsHelp.sysagent);
}

async function cmdSysGive(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_give') && !isOwner(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');
  const { target, rest } = await targetAndRest(ctx);
  const field = rest[0];
  if (!target || !field) return ctx.reply(CommandsHelp.sysagent);

  const adm = db.admin(target);
  if (!adm) return ctx.reply('Данный пользователь не является частью команды Flux.');
  const col = field.startsWith('access_') ? field : 'access_' + field;
  const valid = ['access_reports','access_sysinfo','access_closed','access_answer',
    'access_banreport','access_unbanreport','access_sysban','access_sysunban','access_sysrole',
    'access_givevip','access_givemoney','access_fakecmd','access_getbotstats','access_spam',
    'access_give','access_getquest'];
  if (!valid.includes(col)) return ctx.reply('Неизвестное поле.');
  db.adminSetField(target, col, adm[col] ? 0 : 1);
  return cmdAgent({ ...ctx, args: ['id' + target] });
}

// ================ QUEST ================
async function cmdQuest(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const key = `target_getquest_${ctx.msg.FromId}`;
  if (cache.get(key)) return ctx.reply(`Вы уже рассматриваете беседу #${cache.get(key)}.<br><br>Используйте команду /work ${cache.get(key)}.`);
  const openQuest = db.get(
    `SELECT peer_id FROM peers WHERE sys_mention_worker = @u AND sys_mention_non_active = 0 AND active = 0 LIMIT 1`,
    { u: ctx.msg.FromId }
  );
  if (openQuest) {
    cache.set(key, openQuest.peer_id, 300);
    return ctx.reply(`Вы уже рассматриваете беседу #${openQuest.peer_id}.<br><br>Используйте команду /work ${openQuest.peer_id}.`);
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
}

async function cmdWork(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const key = `target_getquest_${ctx.msg.FromId}`;
  const targetId = parseInt(ctx.args[0]) || cache.get(key);
  if (!targetId) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (p.sys_mention_worker !== ctx.msg.FromId && !isOwner(ctx.msg.FromId)) return ctx.reply('Эту беседу вы не рассматриваете.');

  const names = await api.getNames([p.owner, p.inviter].filter(x => x));
  let text = `ID: ${p.peer_id}<br>`;
  if (p.owner) {
    text += `Владелец: ${api.mention(p.owner, names[p.owner] || 'Пользователь')}<br>`;
    text += `Пригласил бота: ${api.mention(p.inviter, names[p.inviter] || 'Пользователь')}<br>`;
    text += `Последнее название: ${p.title}<br>`;
    text += `Последнее количество человек: ${p.current_members}<br>`;
    text += `Последняя активность: ${p.date_last}<br>`;
    text += `Дата добавления бота в беседу: ${p.date_reg}<br><br>`;
    text += `Поспешите написать владельцу или пригласившему и спросите, почему же они исключили бота из беседы.<br>`;
    text += `Затем, выберите подходящий пункт ниже и укажите его.<br><br>`;
  } else {
    text += `Приглашающий: ${api.mention(p.inviter, names[p.inviter] || 'Пользователь')}<br>`;
    text += `Дата добавления бота в беседу: ${p.date_reg}<br>`;
    text += `Данная беседа не была ни разу активна, Вам нужно написать пригласившему и спросить, по какой причине эту беседу не удалось активировать.<br>`;
    text += `Выберите пункт, по которому владелец не смог активировать конференцию ниже.<br><br>`;
  }

  const reasons = p.owner
    ? { 1: 'не смог активировать по технической проблеме, сейчас она исправлена и конференция активна', 2: 'не смог активировать по технической проблеме, сейчас владелец не хочет попробовать исправить проблему', 3: 'приглашающий самовольно добавил бота, владелец не хотел добавлять', 4: 'не устроили команды/система (указать какие)', 5: 'один из пользователей беседы заблокирован ботом', 6: 'долгое не использование бота (нет нужды использовать бота)', 50: 'приглашающий/владелец игнорирует сообщение агента (время рассмотрения от 100 минут)', 99: 'другое (указать в комментарии)' }
    : { 1: 'не смог активировать по технической проблеме, сейчас она исправлена и конференция активна', 2: 'не смог активировать по технической проблеме, сейчас владелец не хочет попробовать исправить проблему', 3: 'приглашающий самовольно добавил бота, владелец не хотел добавлять', 50: 'приглашающий игнорирует сообщение агента (время рассмотрения от 100 минут)', 99: 'другое (указать в комментарии)' };

  Object.entries(reasons).forEach(([k, v]) => {
    text += `${k}. ${v}<br>`;
  });

  const buttons = Object.entries(reasons).map(([k]) => ({ label: k, command: `sys_work ${targetId} ${k}`, color: 'secondary', type: 'callback' }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 4) rows.push(buttons.slice(i, i + 4));

  cache.set(key, targetId, 300);
  await ctx.reply(text, { keyboard: api.keyboard(rows) });
}

async function cmdSysWork(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const targetId = parseInt(ctx.args[0]);
  const action = parseInt(ctx.args[1]);
  if (!targetId || !action) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');

  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (p.sys_mention_worker !== ctx.msg.FromId && !isOwner(ctx.msg.FromId))
    return ctx.reply('Эту беседу вы не рассматриваете.');

  if (action === 50) {
    if (p.sys_mention_date) {
      const d = new Date(String(p.sys_mention_date).replace(' ', 'T'));
      if (d.getTime() + 7200_000 > Date.now()) {
        return ctx.reply(`Время ожидания овтета - минимум 2 часа. Это время ещё не прошло.<br>Можно будет отправить такой ответ ${new Date(d.getTime() + 7200_000).toLocaleString('ru-RU')}`);
      }
      return ctx.reply(`Используйте команду /closepeer ${targetId}, приложив к ней фотографию (скриншот) игнорирования сообщения.<br>Обратите внимание, скриншот должен быть качественно сделан, где должна быть четко видно время устройства и диалог с владельцем/приглащающим беседы.`);
    }
    return ctx.reply(`Используйте команду /closepeer ${targetId}, приложив к ней фотографию (скриншот) игнорирования сообщения.`);
  }
  if (action === 99) {
    return ctx.reply(`Используйте команду /closecomm ${targetId} [КОММЕНТАРИЙ], приложив к ней фотографию (скриншот) игнорирования сообщения.`);
  }
  return ctx.reply(`Используйте команду /closequest ${targetId} ${action}<br><br>В обязательном порядке перешлите диалог с владельцем/пригласившем и скриншот диалога.`);
}

async function cmdClosePeer(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const key = `target_getquest_${ctx.msg.FromId}`;
  const targetId = parseInt(ctx.args[0]) || cache.get(key);
  if (!targetId) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');

  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (p.sys_mention_worker !== ctx.msg.FromId && !isOwner(ctx.msg.FromId))
    return ctx.reply('Эту беседу вы не рассматриваете.');
  if (!ctx.msg.Attachments?.some(a => a.type === 'photo'))
    return ctx.reply('Необходимо приложить доказательства игнорирования (фотография - скриншот!).<br>Обратите внимание, скриншот должен быть качественно сделан, где должна быть четко видно время устройства и диалог с владельцем/приглащающим беседы.');

  await ctx.reply('Беседа закрыта. Можете взять новую - /quest. Обратите внимание, за поддельные скриншоты следует наказание в виде блокировки возможности использовать бота на 30 дней по пункту 5.6 публичной оферты.');
  db.setPeer(targetId, { sys_mention_non_active: 50 });
  cache.delete(key);
}

async function cmdCloseComm(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const key = `target_getquest_${ctx.msg.FromId}`;
  const targetId = parseInt(ctx.args[0]) || cache.get(key);
  if (!targetId) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');

  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (p.sys_mention_worker !== ctx.msg.FromId && !isOwner(ctx.msg.FromId))
    return ctx.reply('Эту беседу вы не рассматриваете.');
  if (!ctx.msg.FwdMessages?.length || !ctx.msg.Attachments?.some(a => a.type === 'photo'))
    return ctx.reply('Необходимо переслать ваш диалог с владельцем беседы/приглашающего бота и отправить его вместе с командой.');

  const comment = ctx.args.slice(1).join(' ') || 'не указан';
  db.setPeer(targetId, { sys_mention_comment: comment, sys_mention_non_active: 99 });
  cache.delete(key);
  await ctx.reply('Беседа закрыта. Можете взять новую - /quest. Обратите внимание, за поддельные скриншоты следует наказание в виде блокировки возможности использовать бота на 30 дней по пункту 5.6 публичной оферты.');
}

async function cmdCloseQuest(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const key = `target_getquest_${ctx.msg.FromId}`;
  const targetId = parseInt(ctx.args[0]) || cache.get(key);
  const type = parseInt(ctx.args[1]) || 0;
  if (!targetId || ![1, 2, 3, 4, 5, 6, 50, 99].includes(type))
    return ctx.reply('Необходимо указать тип, по которому вы хотите закрыть беседу, при этом прикрепив скриншот и диалог.');

  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (p.sys_mention_worker !== ctx.msg.FromId && !isOwner(ctx.msg.FromId))
    return ctx.reply('Эту беседу вы не рассматриваете.');
  if (!ctx.msg.FwdMessages?.length || !ctx.msg.Attachments?.some(a => a.type === 'photo'))
    return ctx.reply('Необходимо переслать ваш диалог с владельцем беседы/приглашающего бота и отправить его вместе с командой.');

  db.setPeer(targetId, { sys_mention_non_active: type });
  cache.delete(key);
  await ctx.reply('Беседа закрыта. Можете взять новую - /quest. Обратите внимание, за поддельные скриншоты следует наказание в виде блокировки возможности использовать бота на 30 дней по пункту 5.6 публичной оферты.');
}

async function cmdInfoQuest(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getquest')) return ctx.reply('Нет доступа.');
  const targetId = parseInt(ctx.args[0]);
  if (!targetId) return ctx.reply('Использование: /infoquest [ID беседы]');

  const p = db.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: targetId });
  if (!p || !p.sys_mention_worker) return ctx.reply('Введён неправильный ID беседы.');

  const reasons = {
    1: 'не смог активировать по технической проблеме, сейчас она исправлена и конференция активна',
    2: 'не смог активировать по технической проблеме, сейчас владелец не хочет попробовать исправить проблему',
    3: 'приглашающий самовольно добавил бота, владелец не хотел добавлять',
    4: 'не устроили команды/система (указать какие)',
    5: 'один из пользователей беседы заблокирован ботом',
    6: 'долгое не использование бота (нет нужды использовать бота)',
    50: 'приглашающий/владелец игнорирует сообщение агента (время рассмотрения от 100 минут)',
    99: 'другое (указать в комментарии)'
  };
  const names = await api.getNames([p.owner, p.inviter, p.sys_mention_worker].filter(x => x));

  let text = `#${targetId}<br>`;
  text += `Владелец: ${p.owner ? api.mention(p.owner, names[p.owner] || '-') : '-'}<br>`;
  text += `Пригласивший: ${p.inviter ? api.mention(p.inviter, names[p.inviter] || '-') : '-'}<br>`;
  text += `Рассматривающий: ${p.sys_mention_worker ? api.mention(p.sys_mention_worker, names[p.sys_mention_worker] || '-') : '-'}<br>`;
  text += `Статус: ${reasons[p.sys_mention_non_active] || 'на рассмотрении'}<br>`;
  text += `Комментарий: ${p.sys_mention_comment || '-'}<br><br>`;

  const msgs = db.all(`SELECT * FROM closepeer_attachments WHERE peer_id = @p ORDER BY id DESC LIMIT 10`, { p: targetId });
  text += 'Показаны последние 10 сообщений.<br><br>';
  for (const m of msgs) {
    if (m.text && m.text !== 'nil') text += `${m.text}<br>`;
  }
  await ctx.reply(text);
}

// ================ СЕРВИС ================
async function cmdGetInvite(ctx) {
  if (!isOwner(ctx.msg.FromId) && !hasAccess(ctx.msg.FromId, 'access_givevip')) return ctx.reply('Нет доступа.');
  const [targetStr] = ctx.args;
  const target = parseInt(targetStr) || 0;
  let peerId = target;
  if (peerId && peerId < 2_000_000_000) peerId = 2_000_000_000 + peerId;
  if (!peerId) return ctx.reply('Необходимо указать ID конференции.');

  const p = db.peer(peerId);
  if (!p.active) return ctx.reply('Эта беседа неактивна.');

  const res = await api.call('messages.getInviteLink', { peer_id: peerId });
  if (!res?.link) return ctx.reply('Ошибка получения ссылки.');
  await ctx.reply(res.link);
}

async function cmdGetStats(ctx) {
  if (!hasAccess(ctx.msg.FromId, 'access_getbotstats')) return ctx.reply('Нет доступа.');

  const today = new Date();
  const key = `${today.getFullYear()}_${today.getMonth() + 1}_${today.getDate()}`;
  const rows = db.all(`SELECT * FROM stats WHERE date_create = @d AND user_id = -1 ORDER BY peer_id`, { d: key });
  if (!rows.length) return ctx.reply('За текущий период не было активных конференций.');

  let allConferences = rows.length;
  let messages = 0, commands = 0, symbols = 0, words = 0, obscenWords = 0;
  let voices = 0, photos = 0, videos = 0, audios = 0, posts = 0, stickers = 0, smiles = 0;
  let maxPeer = 0, maxMessages = 0;

  for (const r of rows) {
    messages += r.messages;
    if (r.messages > maxMessages) { maxMessages = r.messages; maxPeer = r.peer_id; }
    commands += r.commands;
    words += r.words;
    obscenWords += r.obscen_words;
    voices += r.voices;
    photos += r.photos;
    videos += r.videos;
    audios += r.audios;
    posts += r.posts;
    stickers += r.stickers;
    smiles += r.smiles;
    symbols += r.symbols;
  }

  const maxPeerInfo = maxPeer ? db.peer(maxPeer) : null;
  let nameUrl = '-';
  if (maxPeerInfo && maxPeerInfo.owner) {
    const ownerNames = await api.getNames([maxPeerInfo.owner]);
    nameUrl = api.mention(maxPeerInfo.owner, ownerNames[maxPeerInfo.owner] || 'Пользователь');
  }

  const peerCount = db.get(`SELECT COUNT(*) as c FROM peers`)?.c || 0;

  const percentSmiles = (smiles > 0 && symbols > 0) ? (smiles / symbols * 100).toFixed(2) + '%' : '-';
  const percentNoSmile = (smiles > 0 && symbols > 0) ? ((symbols - smiles) / symbols * 100).toFixed(2) + '%' : '-';
  const percentWords = (words > 0 && messages > 0) ? (words / messages).toFixed(1) : '-';
  const percentWordsSymbols = (symbols > 0 && words > 0) ? ((symbols - smiles) / words).toFixed(1) : '-';
  const percentObwords = (obscenWords > 0 && words > 0) ? (obscenWords / words * 100).toFixed(2) + '%' : '-';
  const percentCmds = (commands > 0 && messages > 0) ? (commands / messages * 100).toFixed(2) + '%' : '-';
  const percentVoices = (voices > 0 && messages > 0) ? (voices / messages * 100).toFixed(2) + '%' : '-';
  const percentPhotos = (photos > 0 && messages > 0) ? (photos / messages * 100).toFixed(2) + '%' : '-';
  const percentVideos = (videos > 0 && messages > 0) ? (videos / messages * 100).toFixed(2) + '%' : '-';
  const percentAudios = (audios > 0 && messages > 0) ? (audios / messages * 100).toFixed(2) + '%' : '-';
  const percentPosts = (posts > 0 && messages > 0) ? (posts / messages * 100).toFixed(2) + '%' : '-';
  const percentStickers = (stickers > 0 && messages > 0) ? (stickers / messages * 100).toFixed(2) + '%' : '-';

  const text =
    `Информация за ${today.toLocaleString('ru-RU')}<br><br>` +
    `Всего сообщений было обработано: ${messages}<br>` +
    `Всего символов: ${symbols}<br>` +
    `Из них смайлов: ${smiles} (${percentSmiles})<br>` +
    `Без смайлов: ${symbols - smiles} (${percentNoSmile})<br><br>` +
    `Всего слов: ${words}<br>` +
    `(по '${percentWords}' слова в сообщении, каждое по '${percentWordsSymbols}' символов)<br><br>` +
    `Нецензурных слов: ${obscenWords} (${percentObwords})<br>` +
    `Команд: ${commands} (${percentCmds})<br>` +
    `Голосовых сообщений: ${voices} (${percentVoices})<br>` +
    `Фотографий: ${photos} (${percentPhotos})<br>` +
    `Видео: ${videos} (${percentVideos})<br>` +
    `Аудиозаписей: ${audios} (${percentAudios})<br>` +
    `Постов: ${posts} (${percentPosts})<br>` +
    `Стикеров: ${stickers} (${percentStickers})<br>` +
    `Бесед было активно: ${allConferences}<br><br>` +
    `Самая активная конференция:<br>` +
    `#${maxPeer} | ${maxMessages} сообщений.<br>` +
    `'${maxPeerInfo?.title || 'Без названия'}' | Владелец: ${nameUrl}<br><br>` +
    `Всего конференций зарегистрировано: ${peerCount}`;

  await ctx.reply(text);
}

async function cmdAsync(ctx) {
  if (!isOwner(ctx.msg.FromId)) return ctx.reply('Нет доступа.');
  const [targetStr] = ctx.args;
  if (targetStr === '-1') {
    const peers = db.all(`SELECT peer_id FROM peers WHERE active = 1`);
    if (!peers.length) return ctx.reply('Нет активных бесед для синхронизации.');
    await ctx.reply(`Запущена синхронизация ${peers.length} бесед, пожалуйста подождите...`);
    let ok = 0, fail = 0;
    for (const p of peers) {
      try {
        const res = await api.getConversationsById(p.peer_id);
        if (res?.chat_settings) {
          db.setPeer(p.peer_id, { title: res.chat_settings.title, current_members: res.chat_settings.members_count });
          ok++;
        } else fail++;
      } catch { fail++; }
      await new Promise(r => setTimeout(r, 350));
    }
    return ctx.reply(`Синхронизация завершена: успешно ${ok}, ошибок ${fail}.`);
  }
  let target = parseInt(targetStr);
  if (!target) return ctx.reply('Необходимо указать ID беседы, про которую идёт речь.');
  if (target < 2_000_000_000) target = 2_000_000_000 + target;

  const res = await api.getConversationsById(target);
  if (!res?.chat_settings) return ctx.reply('Ошибка получения беседы.');

  const chat = res.chat_settings;
  db.setPeer(target, { title: chat.title, current_members: chat.members_count });
  const activation = (db.peer(target).active === 0) ? 'не активна' : 'активна';
  const ownerNames = await api.getNames([db.peer(target).owner]);
  await ctx.reply(`Беседа '${chat.title}' была успешно синхронизирована. Владелец: ${api.mention(db.peer(target).owner, ownerNames[db.peer(target).owner] || '-')} | Участников: ${chat.members_count} | Статус: ${activation}`);
}

// ================ СИСТЕМНЫЕ РОЛИ В БЕСЕДЕ ================
async function cmdAhelp(ctx) {
  if (!isSysAdmin(ctx.msg.FromId)) return ctx.reply('Нет доступа.');

  let current = 'Владелец бота';
  if (!isOwner(ctx.msg.FromId)) {
    const adm = db.admin(ctx.msg.FromId);
    const info = getStaffInfo(adm?.staff_role);
    current = `${info.name} (уровень ${info.level})`;
  }

  const text =
    '👑 Системная справка<br><br>' +
    `Ваш уровень: ${current}<br><br>` +
    '📌 Уровень 70 - Заместитель Директора:<br>' +
    '/sysban, /sysunban, /sysinfo - блокировки и информация<br>' +
    '/sysrole, /gsysrole - системные роли в беседе / объединении<br>' +
    '/sysadmins (/stafflist, /состав), /staffrole - список сотрудников и должность<br>' +
    '/agent, /sys_give - агенты поддержки и их права<br>' +
    '/reports, /getreport, /getdialog, /openreport, /closereport, /answer, /banreport, /unbanreport - тикеты<br>' +
    '/giverub (/givemoney), /giveeuro, /givevip - выдача денег и VIP<br>' +
    '/spam (/рассылка) - рассылка по беседам<br>' +
    '/quest, /work, /sys_work, /closepeer, /closecomm, /closequest, /infoquest - квесты<br>' +
    '/getinvite, /getbotstats, /stickers - сервис<br><br>' +
    '📌 Уровень 80 - Директор (дополнительно):<br>' +
    '/setstaff [ID] [роль], /removestaff [ID] - назначение и снятие должностей<br>' +
    '/giveagent, /givesenior, /givedepcurator, /givecurator, /givedephead, /givehead, /givedepdirector - выдача должностей ниже 80<br><br>' +
    '📌 Уровень 90 - Генеральный Директор (дополнительно):<br>' +
    '/givedirector [ID] - выдача должности Директора<br><br>' +
    '📌 Только владелец бота:<br>' +
    '/giveceo [ID], /check [ID], /uncheck [ID], /async [ID|-1], /settoken [токен]';

  await ctx.reply(text);
  return true;
}

async function cmdSysrole(ctx) {
  if (!isSysAdmin(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');

  const { target, rest } = await targetAndRest(ctx);
  const roleArg = rest[0];
  if (!target || !roleArg) return ctx.reply(CommandsHelp.sysrole);

  const pr = parseInt(roleArg);
  if (isNaN(pr) || pr < 0 || pr > 100) return ctx.reply('Приоритет 0-100.');
  db.setPriority(ctx.msg.PeerId, target, pr);
  const nick = (await api.getNames([target]))[target] || 'Пользователь';
  await ctx.reply(
    `${api.mention(target, nick)} получил новую роль.<br><br>Название: ${db.roleName(ctx.msg.PeerId, pr)}<br>Выдал: Системный Администратор`
  );
}

async function cmdGsysrole(ctx) {
  if (!isSysAdmin(ctx.msg.FromId))
    return ctx.reply('Нет доступа.');

  const { target, rest } = await targetAndRest(ctx);
  const roleArg = rest[0];
  if (!target || !roleArg) return ctx.reply(CommandsHelp.gsysrole);

  const p = db.peer(ctx.msg.PeerId);
  if (p.in_pool === 0) return ctx.reply('Беседа не в объединении.');
  const peers = db.poolPeers(p.in_pool);
  if (!peers.length) return ctx.reply('Беседа не в объединении.');

  const pr = parseInt(roleArg);
  if (isNaN(pr) || pr < 0 || pr > 100) return ctx.reply('Приоритет 0-100.');

  let updated = 0;
  for (const peer of peers) {
    if (!db.peer(peer.peer_id).active && peer.peer_id !== ctx.msg.PeerId) continue;
    db.setPriority(peer.peer_id, target, pr);
    updated++;
    const nick = (await api.getNames([target]))[target] || 'Пользователь';
    await api.sendMessage(
      peer.peer_id,
      `${api.mention(target, nick)} получил новую роль.<br><br>Название: ${db.roleName(peer.peer_id, pr)}<br>Выдал: Системный Администратор`
    );
  }
  if (!updated) await ctx.reply('Не удалось выдать роль ни в одной беседе объединения.');
}

async function cmdStickers(ctx) {
  if (!isOwner(ctx.msg.FromId) && !hasAccess(ctx.msg.FromId, 'access_givevip'))
    return ctx.reply('Нет доступа.');
  const { target } = await targetAndRest(ctx);
  if (!target || target < 0) return ctx.reply('Необходимо указать ID пользователя.');

  const tokenUser = config.tokenUser || '';
  const tokenUserId = config.tokenUserId || 0;
  if (!tokenUser || !tokenUserId) {
    return ctx.reply('Для команды /stickers нужен пользовательский токен: задайте VK_USER_TOKEN и VK_USER_ID в .env.');
  }

  const pickItems = (res) => {
    if (!res) return null;
    if (Array.isArray(res)) {
      const withItems = res.find(b => b && Array.isArray(b.items));
      if (withItems) return withItems.items;
      if (res.length && res[0] && (res[0].sticker_pack || res[0].id)) return res;
      return null;
    }
    if (Array.isArray(res.items)) return res.items;
    if (Array.isArray(res.catalogs)) {
      const c = res.catalogs.find(x => Array.isArray(x.items));
      return c ? c.items : null;
    }
    return null;
  };

  let userStickers = cache.get(`store_cache_${target}`);
  if (!userStickers) {
    const res = await api.call('gifts.getCatalog', {
      access_token: tokenUser,
      user_id: target,
      type: 'stickers',
    });
    userStickers = pickItems(res);
    if (!userStickers) return ctx.reply('Не удалось получить каталог стикеров. Проверьте пользовательский токен и его права.');
    cache.set(`store_cache_${target}`, userStickers, 600);
  }

  let priceCache = cache.get('pricestore_cache');
  if (!priceCache) {
    const res = await api.call('gifts.getCatalog', {
      access_token: tokenUser,
      user_id: tokenUserId,
      type: 'stickers',
    });
    priceCache = pickItems(res);
    if (!priceCache) return ctx.reply('Не удалось получить цены каталога стикеров. Проверьте пользовательский токен.');
    cache.set('pricestore_cache', priceCache, 1200);
  }

  if (userStickers.length >= 1500) {
    return ctx.reply(`Слишком большое количество стикер-паков для бота 😱😱 ${userStickers.length}`);
  }

  const names = await api.getNames([target]);
  let stickersList = '';
  let price = 0;
  let stickerCount = 0;

  try {
    for (let i = 2; i < userStickers.length; i++) {
      if (userStickers[i].disabled != null) {
        price += parseInt(priceCache[i]?.price || 0);
        stickersList += (userStickers[i].sticker_pack?.title || 'Пак') + ', ';
        stickerCount++;
      }
    }
  } catch (ex) {
    return ctx.reply(`Ошибка 05.1 : ${ex.message} 😱😱 ${userStickers.length}`);
  }

  if (stickersList.length > 4) stickersList = stickersList.slice(0, -2);

  const text =
    `😏 ${names[target] || 'Пользователь'} имеет '${stickerCount}' платных стикер-паков. Это примерно '${price}' голосов, '${price * 7}' рублей.<br><br>✍ ${stickersList}<br>`;
  await ctx.reply(text);
}

// ================ НАПОМИНАНИЯ И АВТОЗАКРЫТИЕ ТИКЕТОВ ================
export async function tickReports() {
  try {
    const open = db.all(`SELECT * FROM reports WHERE closed = 0`);
    const now = Date.now();
    for (const r of open) {
      const last = new Date(String(r.last_activity || '').replace(' ', 'T')).getTime();
      if (!last) continue;
      const idleMin = (now - last) / 60_000;
      if (idleMin >= 24 * 60) {
        db.reportSetClose(r.id, 1);
        await api.sendMessage(r.peer_id,
          `Тикет #${r.id} автоматически закрыт по неактивности (более 24 часов без ответа). Если вопрос остался - создайте новый через /report.`
        ).catch(() => {});
        cache.delete(`report_remind_${r.id}`);
        continue;
      }
      if (idleMin >= 30) {
        const rk = `report_remind_${r.id}`;
        if (cache.get(rk)) continue;
        cache.set(rk, 1, 30);
        const targetId = r.worker || 0;
        if (targetId) {
          await api.sendMessage(targetId,
            `⏰ Напоминание: тикет #${r.id} [${r.category || 'Общее'}] ждёт ответа уже более 30 минут. /getdialog ${r.id}`
          ).catch(() => {});
        } else {
          const admins = new Set(config.owners);
          for (const a of db.adminsAll()) {
            if (a.access_reports || a.access_answer) admins.add(a.user_id);
          }
          for (const uid of admins) {
            await api.sendMessage(uid,
              `⏰ Тикет #${r.id} [${r.category || 'Общее'}] не взят в работу более 30 минут. /getreport ${r.id}`
            ).catch(() => {});
          }
        }
      }
    }
  } catch (e) {
    console.error('[REPORT TICK]', e.message);
  }
}

// ================ ШАГ ОТВЕТА НА ТИКЕТ ================
export async function answerTicketStep(msg) {
  const id = cache.get(`answer_ticket_${msg.FromId}`);
  if (!id) {
    setMenu(msg.FromId, MENU.NIL);
    return api.sendMessage(msg.PeerId, 'Вы вернулись обратно в диалог с ботом. Сообщения больше не отправляются в тикет. Не забудьте закрыть его (/close)', {
      replyTo: msg.ConversationMessageId,
    });
  }
  const r = db.reportById(id);
  if (!r) {
    setMenu(msg.FromId, MENU.NIL);
    return api.sendMessage(msg.PeerId, 'Тикет не найден.', {
      replyTo: msg.ConversationMessageId,
    });
  }

  const exitText = (msg.Text || '').trim().toLowerCase();
  if (exitText === 'exit' || exitText === '/exit' || exitText === 'answer' || exitText === '/answer') {
    setMenu(msg.FromId, MENU.NIL);
    return api.sendMessage(msg.PeerId, 'Вы вернулись обратно в диалог с ботом. Сообщения больше не отправляются в тикет. Не забудьте закрыть его (/close)', {
      replyTo: msg.ConversationMessageId,
    });
  }

  const adminAtts = [];
  for (const a of (msg.Attachments || [])) {
    if (a.type === 'photo' && a.photo) {
      adminAtts.push({
        info: {
          type: 'photo', access_key: a.photo.access_key || null, photo_id: a.photo.id,
          photo_album_id: a.photo.album_id || null, photo_owner_id: a.photo.owner_id || null,
          photo_user_id: a.photo.user_id || null, photo_text: a.photo.text || 'Фото'
        },
        attach: `photo${a.photo.owner_id}_${a.photo.id}${a.photo.access_key ? '_' + a.photo.access_key : ''}`
      });
    } else if (a.type === 'doc' && a.doc) {
      adminAtts.push({ info: { type: 'doc', photo_text: a.doc.title || 'Документ' }, attach: `doc${a.doc.owner_id}_${a.doc.id}` });
    } else if (a.type === 'voice' && a.voice) {
      adminAtts.push({ info: { type: 'voice', photo_text: 'Голосовое' }, attach: `audio_message${a.voice.owner_id}_${a.voice.id}` });
    }
  }
  const reportMsgId = db.reportAddMessage(id, msg.FromId, msg.Text || '[вложение]', true, adminAtts.length ? 1 : 0);
  for (const a of adminAtts) db.reportAttachmentAdd(r.peer_id, id, reportMsgId, msg.FromId, a.info);
  db.exec(`UPDATE reports SET last_activity = @d WHERE id = @id`, { d: nowStr(), id });
  const adminNick = (await api.getNames([msg.FromId]))[msg.FromId] || 'Админ';
  const attachStr = adminAtts.map(a => a.attach).filter(Boolean).join(',');
  await api.sendMessage(r.peer_id,
    `---------------<br>[id${r.from_id}|Ваш] тикет #${id} был обновлен.<br><br>💭 Сообщение ${adminNick}:<br>${msg.Text || ''}<br><br>Ваш тикет всё ещё открыт. Если вы хотите отправить сообщение - используйте команду /report<br>---------------`,
    { disable_mentions: false, attachment: attachStr || undefined }
  );
  await api.sendMessage(msg.PeerId, 'Сообщение отправлено в тикет.', {
    replyTo: msg.ConversationMessageId,
  });
}