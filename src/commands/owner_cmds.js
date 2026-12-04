import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl } from '../core/cmdChecker.js';
import { setMenu, MENU, getMenu } from '../core/menu.js';
import { cache } from '../core/cache.js';
import { CommandsHelp } from '../data/commandsList.js';
import { formatDate } from '../core/utils.js';

const cmds = {
  async setup(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'setup'))) return false;
    setMenu(ctx.msg.FromId, MENU.SETUP_MAIN);
    const kb = api.keyboard([[
      { label: 'ДА', command: 'setsettings 1 1 1', color: 'negative' },
      { label: 'НЕТ', command: 'setsettings 1 2 1', color: 'positive' }
    ]]);
    await ctx.reply('Приступим к настройке конференции.<br>Выберите, исключать ли обычных пользователей при выходе?', { keyboard: kb });
    return true;
  },

  async setsettings(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'setsettings'))) return false;
    const [a1, a2] = ctx.args;
    const n1 = parseInt(a1), n2 = parseInt(a2);
    if (isNaN(n1) || isNaN(n2)) return ctx.reply(CommandsHelp.setsettings);

    if (n1 === 1) {
      db.setPeer(ctx.msg.PeerId, { set_kickexit: n2 === 1 ? 1 : 0 });
      setMenu(ctx.msg.FromId, MENU.SETUP_STEP2);
      const kb = api.keyboard([[
        { label: 'ДА', command: 'setsettings 2 1 1', color: 'positive' },
        { label: 'НЕТ', command: 'setsettings 2 2 1', color: 'negative' }
      ]]);
      return ctx.reply((n2 === 1 ? 'Теперь обычные пользователи будут исключены при выходе.' : 'Пользователи не будут исключены.') +
        '<br><br>Исключать ли пользователей с ролью при выходе? (да/нет)', { keyboard: kb });
    }
    if (n1 === 2) {
      db.setPeer(ctx.msg.PeerId, { set_kickexitrole: n2 === 1 ? 1 : 0 });
      setMenu(ctx.msg.FromId, MENU.SETUP_STEP3);
      const kb = api.keyboard([[
        { label: 'ИСКЛЮЧАТЬ', command: 'setsettings 3 1 1', color: 'negative' },
        { label: 'УДАЛЯТЬ СООБЩЕНИЯ', command: 'setsettings 3 2 1', color: 'positive' }
      ]]);
      return ctx.reply((n2 === 1 ? 'Пользователи с ролью будут исключены при выходе.' : 'Пользователи с ролью не будут исключены.') +
        '<br><br>Что делать при нарушении блокировки чата? (исключать/удалять)', { keyboard: kb });
    }
    if (n1 === 3) {
      db.setPeer(ctx.msg.PeerId, { set_typemute: n2 === 1 ? 1 : 2 });
      setMenu(ctx.msg.FromId, MENU.NIL);
      return ctx.reply((n2 === 1 ? 'При нарушении мута — исключение.' : 'При нарушении мута — удаление сообщений.') +
        '<br><br>Базовые настройки завершены. /settings');
    }
    return true;
  },

  async settings(ctx) {
    if (!(await commandsCheck(ctx.msg, 80, 'settings'))) return false;
    const kb = api.keyboard([[
      { label: '1', command: 'settingsinvite', color: 'secondary' },
      { label: '2', command: 'settingsfilter', color: 'secondary' }
    ]]);
    await ctx.reply('Выберите раздел.<br><br>1. Приглашение/выход<br>2. Фильтр сообщений', { keyboard: kb });
    return true;
  },

  async settingsinvite(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'settings'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    const n = ctx.args[0];
    if (!n) {
      const text = 'Выберите настройку:<br><br>' +
        '1. Исключать пользователей без роли при выходе — ' + (p.set_kickexit ? 'включено' : 'выключено') + '<br>' +
        '2. Исключать пользователей с ролью при выходе — ' + (p.set_kickexitrole ? 'включено' : 'выключено') + '<br>' +
        '3. Исключать при приглашении без необходимой роли — ' + (p.set_kickinviter ? 'включено' : 'выключено') + '<br>' +
        '4. Необходимая роль — ' + db.roleName(ctx.msg.PeerId, p.set_inviterrole) + ' (' + p.set_inviterrole + ')<br>' +
        '5. При выходе — ' + (p.set_exitremovenick ? 'удалять ник' : 'оставлять ник');
      const kb = api.keyboard([
        [{ label: '1', command: 'settingsinvite 1', color: 'secondary' }, { label: '2', command: 'settingsinvite 2', color: 'secondary' }, { label: '3', command: 'settingsinvite 3', color: 'secondary' }],
        [{ label: '4', command: 'settingsinvite 4', color: 'secondary' }, { label: '5', command: 'settingsinvite 5', color: 'secondary' }]
      ]);
      return ctx.reply(text, { keyboard: kb });
    }
    const n1 = parseInt(n);
    if (n1 === 1) { db.setPeer(ctx.msg.PeerId, { set_kickexit: p.set_kickexit ? 0 : 1 }); return ctx.reply('Настройка изменена.'); }
    if (n1 === 2) { db.setPeer(ctx.msg.PeerId, { set_kickexitrole: p.set_kickexitrole ? 0 : 1 }); return ctx.reply('Настройка изменена.'); }
    if (n1 === 3) { db.setPeer(ctx.msg.PeerId, { set_kickinviter: p.set_kickinviter ? 0 : 1 }); return ctx.reply('Настройка изменена.'); }
    if (n1 === 4) { return ctx.reply('Используйте /setroleinviter [роль]'); }
    if (n1 === 5) { db.setPeer(ctx.msg.PeerId, { set_exitremovenick: p.set_exitremovenick ? 0 : 1 }); return ctx.reply('Настройка изменена.'); }
    return true;
  },

  async settingsfilter(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'settings'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    const n = parseInt(ctx.args[0]);
    if (!n) {
      const text = 'Выберите настройку:<br><br>' +
        '1. Фото — ' + (p.set_kickphotos === 0 ? 'ничего' : p.set_kickphotos === 1 ? 'удалять' : 'исключать') + '<br>' +
        '2. Посты — ' + (p.set_kickposts === 0 ? 'ничего' : p.set_kickposts === 1 ? 'удалять' : 'исключать') + '<br>' +
        '3. Ссылки — ' + (p.set_kicklinks === 0 ? 'ничего' : p.set_kicklinks === 1 ? 'удалять' : 'исключать') + '<br>' +
        '4. Мат — ' + (p.set_kickobscen === 0 ? 'ничего' : p.set_kickobscen === 1 ? 'удалять' : 'исключать') + '<br>' +
        '5. Флуд — ' + (p.set_action_activity === 0 ? 'ничего' : p.set_action_activity === 1 ? 'исключать' : 'мут') + '<br>' +
        '6. NSFW — ' + (p.set_kicknsfw === 0 ? 'ничего' : p.set_kicknsfw === 1 ? 'удалять' : 'исключать');
      const kb = api.keyboard([
        [{ label: '1', command: 'settingsfilter 1', color: 'secondary' }, { label: '2', command: 'settingsfilter 2', color: 'secondary' }, { label: '3', command: 'settingsfilter 3', color: 'secondary' }],
        [{ label: '4', command: 'settingsfilter 4', color: 'secondary' }, { label: '5', command: 'settingsfilter 5', color: 'secondary' }, { label: '6', command: 'settingsfilter 6', color: 'secondary' }]
      ]);
      return ctx.reply(text, { keyboard: kb });
    }
    const fields = { 1: 'set_kickphotos', 2: 'set_kickposts', 3: 'set_kicklinks', 4: 'set_kickobscen', 5: 'set_action_activity', 6: 'set_kicknsfw' };
    const field = fields[n];
    if (field) {
      const cur = p[field];
      const next = cur === 0 ? 1 : cur === 1 ? 2 : 0;
      db.setPeer(ctx.msg.PeerId, { [field]: next });
      await ctx.reply('Настройка изменена.');
    }
    return true;
  },

  async unity(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'unity'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    if (!p.in_pool) return ctx.reply('Беседа не в объединении.<br><br>/addunity');

    const u = db.pool(p.in_pool);
    if (!u) return ctx.reply('Объединение не найдено.');

    const peers = db.poolPeers(u.id);
    let text = `Беседа в объединении №${u.id}.<br><br>Владелец: ${api.mention(u.owner_id, 'Пользователь')}<br>Название: ${u.name}<br>Описание: ${u.description}<br>Беседы:<br>`;
    peers.forEach((pe, i) => {
      const peer = db.peer(pe.peer_id);
      text += `${i + 1}. ${peer.title || 'Беседа ' + pe.peer_id}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  async unites(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const unites = db.poolList(ctx.msg.FromId);
    if (!unites.length) return ctx.reply('Вы не имеете объединений.<br><br>/createunity');

    let text = `${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} имеет ${unites.length} объединений.<br><br>`;
    unites.forEach(u => {
      text += `№${u.id} — ${u.name} (${u.peers} бесед).<br>`;
    });
    text += '<br>/addunity [ID]';
    await ctx.reply(text);
    return true;
  },

  async addunity(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;

    const arg = ctx.args[0];
    let unites = db.poolList(ctx.msg.FromId);

    if (!unites.length) {
      const newId = db.poolCreate(ctx.msg.FromId);
      unites = db.poolList(ctx.msg.FromId);
      await ctx.reply(`Создано объединение №${newId}.`);
    }

    const target = arg ? unites.find(u => u.id === parseInt(arg) || u.name.toLowerCase() === arg.toLowerCase()) : unites[0];
    if (!target) return ctx.reply('Объединение не найдено.');

    const p = db.peer(ctx.msg.PeerId);
    if (p.in_pool === target.id) return ctx.reply('Беседа уже в этом объединении.');

    const hasVip = db.userIsVip(ctx.msg.FromId);
    const maxPeers = hasVip ? (db.account(ctx.msg.FromId).vip_type >= 5 ? 25 : 4 + db.account(ctx.msg.FromId).vip_type * 3) : 4;
    if (target.peers >= maxPeers) return ctx.reply(`Достигнут лимит бесед (${maxPeers}).`);

    if (p.in_pool) {
      db.exec(`UPDATE pools SET peers = peers - 1 WHERE id = @id`, { id: p.in_pool });
    }
    db.exec(`UPDATE pools SET peers = peers + 1 WHERE id = @id`, { id: target.id });
    db.setPeer(ctx.msg.PeerId, { in_pool: target.id });
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} присоединил беседу к объединению №${target.id} (${target.name}).`);
    return true;
  },

  async removeunity(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const p = db.peer(ctx.msg.PeerId);
    if (!p.in_pool) return ctx.reply('Беседа не в объединении.');

    const u = db.pool(p.in_pool);
    if (!u) return ctx.reply('Объединение не найдено.');

    db.exec(`UPDATE pools SET peers = peers - 1 WHERE id = @id`, { id: u.id });
    db.setPeer(ctx.msg.PeerId, { in_pool: 0 });
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} инициировал выход из объединения №${u.id}.`);
    return true;
  },

  async createunity(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;

    const unites = db.poolList(ctx.msg.FromId);
    const hasVip = db.userIsVip(ctx.msg.FromId);
    const maxUnites = hasVip ? (db.account(ctx.msg.FromId).vip_type >= 5 ? 18 : 6 + (db.account(ctx.msg.FromId).vip_type - 1) * 3) : 4;
    if (unites.length >= maxUnites) return ctx.reply(`Максимум объединений (${maxUnites}) достигнут.`);

    const id = db.poolCreate(ctx.msg.FromId);
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} создал объединение №${id}. /addunity ${id}`);
    return true;
  },

  async editunity(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;

    const arg = ctx.args[0];
    const unites = db.poolList(ctx.msg.FromId);
    const target = arg ? unites.find(u => u.id === parseInt(arg) || u.name.toLowerCase() === arg.toLowerCase()) : null;
    if (!target) return ctx.reply('Объединение не найдено.');

    const kb = api.keyboard([[
      { label: 'Название', command: `editunityname ${target.id}`, color: 'secondary' },
      { label: 'Описание', command: `editunitydesc ${target.id}`, color: 'secondary' }
    ]]);
    await ctx.reply(`Для редактирования объединения №${target.id} (${target.name}) нажмите кнопку.`, { keyboard: kb });
    cache.set(`unity_edit_${ctx.msg.FromId}`, target.id, 10);
    return true;
  },

  async editunityname(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const name = ctx.args.join(' ');
    if (!name) {
      setMenu(ctx.msg.FromId, MENU.EDITUNITY_SETNAME);
      return ctx.reply('Введите название для объединения (до 50 символов).');
    }
    const id = cache.get(`unity_edit_${ctx.msg.FromId}`);
    if (!id) return ctx.reply('Объединение не найдено.');
    if (name.length > 50) return ctx.reply('Слишком длинное название.');
    db.exec(`UPDATE pools SET name = @n WHERE id = @id`, { n: name, id });
    await ctx.reply(`Название объединения изменено на "${name}".`);
    return true;
  },

  async editunitydesc(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const desc = ctx.args.join(' ');
    if (!desc) {
      setMenu(ctx.msg.FromId, MENU.EDITUNITY_SETDESCRIPTION);
      return ctx.reply('Введите описание для объединения (до 100 символов).');
    }
    const id = cache.get(`unity_edit_${ctx.msg.FromId}`);
    if (!id) return ctx.reply('Объединение не найдено.');
    if (desc.length > 100) return ctx.reply('Слишком длинное описание.');
    db.exec(`UPDATE pools SET description = @d WHERE id = @id`, { d: desc, id });
    await ctx.reply('Описание объединения изменено.');
    return true;
  },

  async deleteunity(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const arg = ctx.args[0];
    const unites = db.poolList(ctx.msg.FromId);
    const target = arg ? unites.find(u => u.id === parseInt(arg) || u.name.toLowerCase() === arg.toLowerCase()) : null;
    if (!target) return ctx.reply('Объединение не найдено.');

    db.poolDelete(target.id);
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} удалил объединение №${target.id} (${target.name}).`);
    return true;
  },

  async addspec(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'addspec'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.addspec);
    const target = Number(targetStr);

    const user = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const tm = db.member(ctx.msg.PeerId, target);
    if (user.priority <= tm.priority) return ctx.reply('Нельзя изменить группу человека с ролью выше или равной вашей.');
    if (tm.priority >= 80) return ctx.reply('Уже имеет роль выше или равную.');

    db.setPriority(ctx.msg.PeerId, target, 80);
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    const kb = api.keyboard([[{ label: 'Снять', command: `rr id${target}`, color: 'negative' }]]);
    await ctx.reply(`${nick} получил права главного администратора.<br>Выдал: ${adminNick}`, { keyboard: kb });
    return true;
  },

  async gaddspec(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'gaddspec'))) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.gaddspec);
    const target = Number(targetStr);
    const p = db.peer(ctx.msg.PeerId);
    if (!p.in_pool) return ctx.reply('Беседа не в объединении.');
    const peers = db.poolPeers(p.in_pool);
    if (peers.length <= 1) return ctx.reply('Нужно минимум 2 беседы.');

    for (const pp of peers) {
      const user = db.member(pp.peer_id, ctx.msg.FromId);
      if (user.priority < 80) continue;
      const tm = db.member(pp.peer_id, target);
      if (!tm || user.priority <= tm.priority || tm.priority >= 80) continue;
      db.setPriority(pp.peer_id, target, 80);
      const nick = nickUrl(pp.peer_id, target);
      const adminNick = nickUrl(pp.peer_id, ctx.msg.FromId);
      await api.sendMessage(pp.peer_id, `${nick} получил права главного администратора.<br>Выдал: ${adminNick}`);
    }
    return true;
  },

  async wipe(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'wipe'))) return false;
    const what = (ctx.args[0] || '').toLowerCase();
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
    if (what === 'warns') {
      db.exec(`UPDATE warns SET deleted = 1 WHERE peer_id = @p`, { p: ctx.msg.PeerId });
      return ctx.reply(`${adminNick} произвел очистку предупреждений.`);
    }
    if (what === 'bans') {
      db.exec(`DELETE FROM bans WHERE peer_id = @p`, { p: ctx.msg.PeerId });
      return ctx.reply(`${adminNick} произвел очистку чёрного списка.`);
    }
    if (what === 'nicks') {
      db.exec(`UPDATE peer_members SET nick = NULL WHERE peer_id = @p`, { p: ctx.msg.PeerId });
      return ctx.reply(`${adminNick} произвел очистку никнеймов.`);
    }
    if (what === 'roles') {
      db.exec(`UPDATE peer_members SET priority = 0 WHERE peer_id = @p`, { p: ctx.msg.PeerId });
      return ctx.reply(`${adminNick} произвел очистку ролей.`);
    }
    return ctx.reply(CommandsHelp.wipe);
  },

  async owner(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.owner);

    const kb = api.keyboard([[{ label: 'Передать', command: `addowner id${targetStr}`, color: 'negative' }]]);
    await ctx.reply(
      'Вы хотите добавить владельца в беседе.<br><br>Пользователь получит полный доступ к управлению.<br><br>Если уверены — нажмите кнопку ниже.',
      { keyboard: kb }
    );
    return true;
  },

  async addowner(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    const [targetStr] = await getArguments(ctx.msg, ['id']);
    if (!targetStr) return ctx.reply(CommandsHelp.addowner);
    const target = Number(targetStr);

    db.setPriority(ctx.msg.PeerId, target, 100);
    const names = await api.getNames([ctx.msg.FromId, target]);
    await ctx.reply(`${api.mention(target, names[target] || 'Пользователь')} получил права владельца конференции.<br><br>Выдал: ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователь')}`);
    return true;
  },

  async whitelistlinks(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'whitelistlinks'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    if (p.set_kicklinks === 0) return ctx.reply('Фильтр ссылок выключен. !settings');

    const list = db.whitelistGet(ctx.msg.PeerId);
    if (!list.length) return ctx.reply('Все ссылки запрещены.<br><br>/addlink [ссылка]');

    let text = 'Список разрешенных ссылок:<br><br>';
    list.forEach((l, i) => { text += `${i + 1}. Домен: ${l.domain}<br>`; });
    await ctx.reply(text);
    return true;
  },

  async addlink(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'addlink'))) return false;
    const url = ctx.args[0];
    if (!url) return ctx.reply('Укажите ссылку.');
    try {
      const u = new URL(url.startsWith('http') ? url : 'http://' + url);
      const host = u.hostname.replace('www.', '');
      const exists = db.whitelistGet(ctx.msg.PeerId).find(w => w.domain === host);
      if (exists) return ctx.reply('Этот домен уже в списке.');
      db.whitelistAdd(ctx.msg.PeerId, host, ctx.msg.FromId);
      await ctx.reply(`'${host}' добавлен в список разрешенных.`);
    } catch {
      await ctx.reply('Ссылка не распознана.');
    }
    return true;
  },

  async removelink(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'removelink'))) return false;
    const url = ctx.args[0];
    if (!url) return ctx.reply('Укажите ссылку.');
    try {
      const u = new URL(url.startsWith('http') ? url : 'http://' + url);
      const host = u.hostname.replace('www.', '');
      db.whitelistDel(ctx.msg.PeerId, host);
      await ctx.reply(`'${host}' удалён из списка.`);
    } catch {}
    return true;
  },

  async setroleinviter(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'setroleinviter'))) return false;
    const arg = ctx.args[0];
    if (!arg) return ctx.reply(CommandsHelp.setroleinviter);
    const pr = parseInt(arg) || 0;
    db.setPeer(ctx.msg.PeerId, { set_inviterrole: pr });
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} установил роль для приглашения: ${pr}`);
    return true;
  },

  async peertoken(ctx) {
    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    if (m.priority !== 100) return false;
    return ctx.reply('Токен устанавливается через /settoken в ЛС боту.');
  },

  async sync(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'sync'))) return false;
    const conv = await api.getConversationsById(ctx.msg.PeerId);
    if (!conv) return ctx.reply('Ошибка получения беседы.');
    const chat = conv.chat_settings;
    db.setPeer(ctx.msg.PeerId, { title: chat.title, current_members: chat.members_count });
    await ctx.reply(`Конференция "${chat.title}" синхронизирована.`);
    return true;
  },

  async games(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'games'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    const newVal = p.set_games ? 0 : 1;
    db.setPeer(ctx.msg.PeerId, { set_games: newVal });
    await ctx.reply(newVal ? 'Игровые функции включены.' : 'Игровые функции отключены.');
    return true;
  },

  async mentions(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'mentions'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    const newVal = p.set_mentions ? 0 : 1;
    db.setPeer(ctx.msg.PeerId, { set_mentions: newVal });
    await ctx.reply(newVal ? 'Уведомления включены.' : 'Уведомления отключены.');
    return true;
  },

  async migration(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'migration'))) return false;
    if (!ctx.msg.ReplyMessage) return ctx.reply(CommandsHelp.migration);
    const fromId = ctx.msg.ReplyMessage.from_id;
    const text = ctx.msg.ReplyMessage.text || '';
    if (fromId >= 0) return ctx.reply('Это не сообщение бота.');

    let imported = 0;
    if (fromId === -206422000 || fromId === -199631114 || fromId === -178513588) {
      const lines = text.split('\n');
      for (const line of lines) {
        const m = line.match(/\[id(\d+)\|([^\]]+)\]\s*[-—]\s*(.+)/);
        if (m) {
          const uid = parseInt(m[1]);
          const nick = m[3].trim();
          if (uid && nick) { db.setNick(ctx.msg.PeerId, uid, nick); imported++; }
        }
      }
    } else if (fromId === -174105461) {
      const lines = text.split('\n');
      for (const line of lines) {
        const m = line.match(/\[id(\d+)\|([^\]]+)\]\s*—\s*(.+)/);
        if (m) {
          const uid = parseInt(m[1]);
          const nick = m[2].trim();
          if (uid && nick) { db.setNick(ctx.msg.PeerId, uid, nick); imported++; }
        }
      }
    } else {
      return ctx.reply('Бот не поддерживается. Список: vk.cc/ckZmPs');
    }
    await ctx.reply(`Импортировано никнеймов: ${imported}.`);
    return true;
  },

  async editcmd(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'editcmd'))) return false;
    const cmd = ctx.args[0]?.replace(/^[!/+]/g, '').toLowerCase();
    if (!cmd) return ctx.reply(CommandsHelp.editcmd);

    cache.set(`editcmd_target_${ctx.msg.PeerId}_${ctx.msg.FromId}`, cmd, 10);
    setMenu(ctx.msg.FromId, MENU.EDITCMD);
    await ctx.reply(`Введена команда: '${cmd}'.<br>Следующим сообщением отправьте необходимую роль для выполнения этой команды без лишних символов.`);
    return true;
  },

  async geditcmd(ctx) {
    if (!(await commandsCheck(ctx.msg, 100, 'geditcmd'))) return false;
    const p = db.peer(ctx.msg.PeerId);
    if (p.in_pool === 0) return ctx.reply('Беседа не в объединении.');
    const peers = db.poolPeers(p.in_pool);
    if (peers.length <= 1) return ctx.reply('Нужно минимум 2 беседы.');
    const cmd = (ctx.args[0] || '').replace(/^[!/+]/g, '').toLowerCase();
    if (!cmd) return ctx.reply(CommandsHelp.geditcmd);
    cache.set(`geditcmd_target_${ctx.msg.PeerId}_${ctx.msg.FromId}`, cmd, 10);
    setMenu(ctx.msg.FromId, MENU.GEDITCMD);
    await ctx.reply(`Введена команда '${cmd}'.<br>Отправьте роль следующим сообщением.`);
    return true;
  },
};

export async function setupStep1(msg) {
  const m = db.member(msg.PeerId, msg.FromId);
  if (m.priority < 100) return;
  const yes = /да|yes|lf/i.test(msg.Text);
  db.setPeer(msg.PeerId, { set_kickexit: yes ? 1 : 0 });
  setMenu(msg.FromId, MENU.SETUP_STEP2);
  const kb = api.keyboard([[
    { label: 'ДА', command: 'setsettings 2 1 1', color: 'positive' },
    { label: 'НЕТ', command: 'setsettings 2 2 1', color: 'negative' }
  ]]);
  await api.sendMessage(msg.PeerId, 'Теперь укажите, исключать ли пользователей с ролью при выходе? (да/нет)', { keyboard: kb });
}

export async function setupStep2(msg) {
  setMenu(msg.FromId, MENU.SETUP_STEP3);
  const kb = api.keyboard([[
    { label: 'ИСКЛЮЧАТЬ', command: 'setsettings 3 1 1', color: 'negative' },
    { label: 'УДАЛЯТЬ', command: 'setsettings 3 2 1', color: 'positive' }
  ]]);
  await api.sendMessage(msg.PeerId, 'Что делать при нарушении блокировки чата? (исключать/удалять сообщения)', { keyboard: kb });
}

export async function setupStep3(msg) {
  const mode = /исключ/i.test(msg.Text) ? 1 : 2;
  db.setPeer(msg.PeerId, { set_typemute: mode });
  setMenu(msg.FromId, MENU.NIL);
  await api.sendMessage(msg.PeerId, 'Настройка завершена!');
}

export async function editcmdStep(msg) {
  const cmd = cache.get(`editcmd_target_${msg.PeerId}_${msg.FromId}`);
  setMenu(msg.FromId, MENU.NIL);
  if (!cmd) return;
  const pr = parseInt(msg.Text);
  if (isNaN(pr)) return api.sendMessage(msg.PeerId, 'Нужен номер приоритета.');
  db.cmdRuleSet(msg.PeerId, cmd, pr, msg.FromId);
  await api.sendMessage(msg.PeerId, `Команда '${cmd}' теперь доступна с роли '${db.roleName(msg.PeerId, pr)}'.`);
}

export async function geditcmdStep(msg) {
  const cmd = cache.get(`geditcmd_target_${msg.PeerId}_${msg.FromId}`);
  setMenu(msg.FromId, MENU.NIL);
  if (!cmd) return;
  const pr = parseInt(msg.Text);
  if (isNaN(pr) || pr < 0 || pr > 100) return api.sendMessage(msg.PeerId, 'Нужен приоритет 0-100.');
  db.cmdRuleSet(msg.PeerId, cmd, pr, msg.FromId);
  await api.sendMessage(msg.PeerId, `Команда '${cmd}' теперь доступна с роли '${db.roleName(msg.PeerId, pr)}'.`);
}

export async function handle(ctx) {
  const map = {
    setup: cmds.setup,
    setsettings: cmds.setsettings,
    settings: cmds.settings,
    settingsinvite: cmds.settingsinvite,
    settingsfilter: cmds.settingsfilter,
    unity: cmds.unity,
    unites: cmds.unites,
    addunity: cmds.addunity,
    removeunity: cmds.removeunity,
    createunity: cmds.createunity,
    editunity: cmds.editunity,
    editunityname: cmds.editunityname,
    editunitydesc: cmds.editunitydesc,
    deleteunity: cmds.deleteunity,
    addspec: cmds.addspec,
    gaddspec: cmds.gaddspec,
    wipe: cmds.wipe,
    owner: cmds.owner,
    addowner: cmds.addowner,
    whitelistlinks: cmds.whitelistlinks,
    addlink: cmds.addlink,
    removelink: cmds.removelink,
    setroleinviter: cmds.setroleinviter,
    peertoken: cmds.peertoken,
    editcmd: cmds.editcmd,
    geditcmd: cmds.geditcmd,
    sync: cmds.sync,
    games: cmds.games,
    mentions: cmds.mentions,
    migration: cmds.migration,
  };
  if (map[ctx.command]) return map[ctx.command](ctx);
  return false;
}