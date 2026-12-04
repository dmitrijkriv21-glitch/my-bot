import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { commandsCheck, getArguments, nickUrl } from '../core/cmdChecker.js';
import { emojiCount, emojiClear, nowStr, parseSqlDate, formatDate } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { cache } from '../core/cache.js';

const cmds = {
  async help(ctx) {
    await ctx.reply(
      '🔔 Flux удобный и простой бот.<br><br>' +
      'Разобраться с командами вам поможет статья - vk.ru/@fluxmanager-flux-komandy-bota'
    );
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
    const [targetStr, ...reasonArr] = ctx.args;
    const target = await api.resolveId(ctx.msg.ReplyMessage?.from_id || targetStr);
    if (!target) return ctx.reply(CommandsHelp.ban);
    const reason = reasonArr.join(' ') || 'не указана';
    const nick = nickUrl(ctx.msg.PeerId, target);
    const adminNick = nickUrl(ctx.msg.PeerId, ctx.msg.FromId);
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
      vip: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 19).replace('T', ' ')
    });
    if (ownerId) db.setPriority(ctx.msg.PeerId, ownerId, 100);

    const kb = api.keyboard([[{ label: 'НАСТРОИТЬ', command: 'setup', color: 'positive', type: 'callback' }]]);
    await ctx.reply(
      'Ваша конференция активирована. Админам присвоена роль главного администратора.<br>' +
      '<br>Список команд: vk.cc/chn5E6',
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
      const nm = mem.nick || names[r.user_id] || 'Пользователь';
      text += `- ${api.mention(r.user_id, nm)}<br>`;
    }
    await ctx.reply(text);
    return true;
  },

  async stats(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'stats'))) return false;

    const target = ctx.msg.ReplyMessage?.from_id
      || (ctx.args[0] ? await api.resolveId(ctx.args[0]) : ctx.msg.FromId);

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

  async setnick(ctx) { return false; },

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
    const page = Number(pageStr) || 1;
    const perPage = 25;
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
    const total = Math.ceil(logs.length / perPage) || 1;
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
    const [targetStr, ...textArr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target || !textArr.length) return ctx.reply(CommandsHelp.question);

    const text = textArr.join(' ');
    if (text.length >= 400) return ctx.reply('Максимум 400 символов.');
    const targetA = db.account(target);
    if (targetA.accept_ls !== 1) return ctx.reply('К сожалению, указанный человек не разрешил получать сообщения от нашего бота, необходимо чтобы он написал [fluxmanager|боту] любое сообщение.');

    const res = db.exec(`INSERT INTO questions (user_id, from_id, question) VALUES (@u, @f, @t)`, { u: target, f: ctx.msg.FromId, t: text });
    const id = res.lastInsertRowid;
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

  async обнять(ctx) { return rpCommand(ctx, 'обнял(а)'); },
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
  if (cmds[ctx.command]) return cmds[ctx.command](ctx);
  return false;
}