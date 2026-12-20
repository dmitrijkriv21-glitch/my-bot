import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { formatMoney, formatEuro, formatDoll, parseMoney, nowStr, formatDate, addMinutes } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';
import { cache } from '../core/cache.js';
import { splitTarget } from '../core/cmdChecker.js';
import {
  awardAchievement, listAchievements, ACHIEVEMENTS,
  ensureDailyQuest, dailyQuestText, claimDailyQuest, addDailyProgress
} from '../core/economy.js';

// ============ Магазин: реальные списки ============
const SHOPS = {
  cars: [
    { id: 1, name: 'Лада Веста', price: 1_500_000 },
    { id: 2, name: 'Toyota Camry', price: 4_000_000 },
    { id: 3, name: 'BMW M5', price: 12_000_000 },
    { id: 4, name: 'Mercedes G-Class', price: 25_000_000 },
    { id: 5, name: 'Lamborghini Urus', price: 80_000_000 },
  ],
  boats: [
    { id: 1, name: 'Лодка', price: 500_000 },
    { id: 2, name: 'Катер', price: 5_000_000 },
    { id: 3, name: 'Яхта', price: 20_000_000 },
    { id: 4, name: 'Мега-яхта', price: 150_000_000 },
  ],
  airplanes: [
    { id: 1, name: 'Cessna 172', price: 30_000_000 },
    { id: 2, name: 'Boeing 737', price: 500_000_000 },
    { id: 3, name: 'Airbus A380', price: 1_500_000_000 },
  ],
  helicopters: [
    { id: 1, name: 'Robinson R22', price: 15_000_000 },
    { id: 2, name: 'Bell 407', price: 60_000_000 },
    { id: 3, name: 'Apache', price: 300_000_000 },
  ],
  houses: [
    { id: 1, name: 'Квартира-студия', price: 3_000_000 },
    { id: 2, name: 'Дом', price: 25_000_000 },
    { id: 3, name: 'Особняк', price: 100_000_000 },
    { id: 4, name: 'Пентхаус', price: 500_000_000 },
  ],
  smartphones: [
    { id: 1, name: 'iPhone 15', price: 120_000 },
    { id: 2, name: 'Samsung S24 Ultra', price: 140_000 },
    { id: 3, name: 'Vertu Signature', price: 2_000_000 },
  ],
  computers: [
    { id: 1, name: 'Игровой ПК', price: 300_000 },
    { id: 2, name: 'MacBook Pro', price: 250_000 },
    { id: 3, name: 'Серверная стойка', price: 3_000_000 },
  ],
};

function getItem(category, id) {
  return (SHOPS[category] || []).find(i => i.id === id);
}

function getMarriage(peerId, userId) {
  return db.get(`SELECT * FROM marriages WHERE peer_id = @p AND (husband = @u OR wife = @u)`, { p: peerId, u: userId });
}

function getSlave(userId) {
  return db.get(`SELECT * FROM slaves WHERE user_id = @u`, { u: userId });
}
function getSlaves(ownerId) {
  return db.all(`SELECT * FROM slaves WHERE owner = @o ORDER BY job_pay DESC`, { o: ownerId });
}

const cmds = {
  // ============ ПРОФИЛЬ (как в C# game_cmd_profile) ============
  async профиль(ctx) { return profileCmd(ctx); },
  async profile(ctx) { return profileCmd(ctx); },
  async проф(ctx) { return profileCmd(ctx); },

  // ============ БАЛАНС (как в C# game_cmd_balance) ============
  async баланс(ctx) {
    const a = db.account(ctx.msg.FromId);
    await ctx.reply(
      'На ваших счетах:<br>' +
      '💴 Рублей: ' + formatMoney(a.rubs) + '<br>' +
      '💵 Долларов: ' + formatDoll(a.dollars) + '<br>' +
      '💷 Евро: ' + formatEuro(a.euros) + '<br>' +
      '👑 Рейтинг: ' + a.rating
    );
    return true;
  },

  // ============ БОНУС (как в C# game_cmd_bonus) ============
  async бонус(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (a.date_bonus_last) {
      const last = new Date(a.date_bonus_last);
      if (Date.now() - last < 86400_000) {
        return ctx.reply('Вы уже получали бонус. Следующий будет доступен ' + formatDate(new Date(last.getTime() + 86400_000).toISOString()));
      }
    }
    let mnoj = 0;
    if (db.userIsVip(ctx.msg.FromId)) mnoj = Math.min(20, a.vip_type + 1);
    const prize = mnoj > 0
      ? Math.floor((10000 * mnoj) + Math.random() * (20000 * mnoj))
      : Math.floor(10000 + Math.random() * 20000);
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs + prize, date_bonus_last: nowStr() });
    const nextDate = formatDate(new Date(Date.now() + 86400_000).toISOString());
    if (mnoj > 0) {
      await ctx.reply(`Вы получили увеличенный бонус (для VIP) в размере ${formatMoney(prize)}.<br>Следующий будет доступен ${nextDate}`);
    } else {
      await ctx.reply(`Вы получили бонус в размере ${formatMoney(prize)}.<br>Следующий будет доступен ${nextDate}`);
    }
    return true;
  },

  // ============ КАЗИНО (как в C# game_cmd_kazino) ============
  async казино(ctx) {
    const a = db.account(ctx.msg.FromId);
    const arg = ctx.args[0];
    if (!arg) return ctx.reply('Необходимо указать сумму ставки.<br><br>Пример: !казино 5к или !казино все');
    let bet = /все|всё/i.test(arg) ? a.rubs : parseMoney(arg);
    if (bet <= 0) return ctx.reply('Ставка не может быть меньше или равна нулю.<br><br>Пример: !казино 5к или !казино все');
    if (bet > a.rubs) {
      if (a.rubs === 0) return ctx.reply('Вы не можете играть в казино, у Вас 0 рублей на аккаунте. ');
      return ctx.reply('Упс! На Вашем счету с рублями недостаточно средств!<br><br>💴 Рублей на счету: ' + formatMoney(a.rubs));
    }

    const chanseX5 = a.chanse_kazino ?? 5;
    const randChanse = Math.floor(Math.random() * 100) + 1;
    let resultWin = 0;
    let resultText = `Ваша ставка: ${formatMoney(bet)}<br>`;

    if (randChanse < chanseX5) {
      resultWin = bet * 5;
      resultText += '💪 Вы сорвали КУШ! ' + formatMoney(resultWin) + ' (x5)!';
    } else if (randChanse >= 80) {
      resultWin = -Math.floor(bet / 2);
      resultText += '😕 Вы проиграли ' + formatMoney(Math.abs(resultWin)) + ' (x0.5)!';
    } else if (randChanse >= 70) {
      resultWin = -Math.floor(bet / 3);
      resultText += '😕 Вы проиграли ' + formatMoney(Math.abs(resultWin)) + ' (x0.33)!';
    } else if (randChanse >= 55) {
      resultWin = 0;
      resultText += '🤭 Вы остались при своем! (x1)!';
    } else if (randChanse >= 40) {
      resultWin = Math.floor(bet / 3);
      resultText += '💥 Вы выиграли ' + formatMoney(resultWin) + ' (x1.33)!';
    } else if (randChanse >= 25) {
      resultWin = Math.floor(bet / 5);
      resultText += '💥 Вы выиграли ' + formatMoney(resultWin) + ' (x1.2)!';
    } else {
      resultWin = -bet;
      resultText += '😫 Вы проиграли ' + formatMoney(bet) + ' (x0)!';
    }

    const newBal = a.rubs + resultWin;
    db.setAccount(ctx.msg.FromId, { rubs: newBal });
    addDailyProgress(ctx.msg.FromId, 'casino');
    if (resultWin >= bet * 4) awardAchievement(ctx.msg.FromId, 'first_win', ctx.msg.PeerId);
    if (newBal >= 1_000_000) awardAchievement(ctx.msg.FromId, 'millionaire', ctx.msg.PeerId);

    const bet15 = Math.floor(bet * 1.5);
    const bet05 = Math.floor(bet * 0.5);
    const btns = [{ label: 'Повторить', command: 'казино ' + bet, color: 'secondary' }];
    if (bet15 >= 1 && bet15 <= newBal) btns.push({ label: 'Ставка x1.5', command: 'казино ' + bet15, color: 'secondary' });
    if (bet05 >= 1 && bet05 <= newBal) btns.push({ label: 'Ставка x0.5', command: 'казино ' + bet05, color: 'secondary' });
    btns.push({ label: 'Поставить ВСЁ', command: 'казино все', color: 'secondary' });

    resultText += '<br>💴 Рублей на счету: ' + formatMoney(newBal);
    await ctx.reply(resultText, { keyboard: api.keyboard([btns]) });
    return true;
  },

  // ============ РУЛЕТКА (как в C# game_cmd_roulette) ============
  async рулетка(ctx) {
    const a = db.account(ctx.msg.FromId);
    const [sumArg, colorArg] = ctx.args;
    if (!sumArg || !colorArg) return ctx.reply('Необходимо указать все параметры.<br><br>Пример: !рулетка 5к красный или !рулетка все черный');
    let bet = /все|всё/i.test(sumArg) ? a.rubs : parseMoney(sumArg);
    if (bet <= 0) return ctx.reply('Ставка не может быть меньше или равна нулю.<br><br>Пример: !рулетка 5к красный или !рулетка все черный');
    if (bet > a.rubs) {
      if (a.rubs === 0) return ctx.reply('Вы не можете играть в казино, у Вас 0 рублей на аккаунте. ');
      return ctx.reply('Упс! На Вашем счету с рублями недостаточно средств!<br><br>💴 Рублей на счету: ' + formatMoney(a.rubs));
    }
    const isRed = /красн|red/i.test(colorArg);
    const isBlack = /черн|чёрн|black/i.test(colorArg);
    if (!isRed && !isBlack) return ctx.reply('Необходимо указать все параметры.<br><br>Пример: !рулетка 5к красный или !рулетка все черный');
    const Stav = isRed ? 1 : 2;
    const randStav = Math.floor(Math.random() * 2) + 1;
    let resultWin = 0;
    let resultText = `Ваша ставка: ${formatMoney(bet)} - ${colorArg}<br>`;

    if (randStav !== Stav) {
      resultWin = -bet;
      const color = randStav === 1 ? 'красный' : 'чёрный';
      resultText += '😫 Вы проиграли ' + formatMoney(bet) + ' (x0 - ' + color + ')!';
    } else {
      const chanseX5 = a.chanse_kazino ?? 5;
      const randChanse = Math.floor(Math.random() * 100) + 1;
      if (randChanse < chanseX5) {
        resultWin = bet * 5;
        resultText += '💪 Вы сорвали КУШ! ' + formatMoney(resultWin) + ' (x5)!';
      } else if (randChanse >= 55) {
        resultWin = 0;
        resultText += '🤭 Вы остались при своем! (x1)!';
      } else if (randChanse >= 30) {
        resultWin = Math.floor(bet / 3);
        resultText += '💥 Вы выиграли ' + formatMoney(resultWin) + ' (x1.33)!';
      } else if (randChanse >= 15) {
        resultWin = Math.floor(bet / 5);
        resultText += '💥 Вы выиграли ' + formatMoney(resultWin) + ' (x1.2)!';
      } else {
        resultWin = bet * 2;
        resultText += '💥 Вы выиграли ' + formatMoney(resultWin) + ' (x2)!';
      }
    }

    const newBal = a.rubs + resultWin;
    db.setAccount(ctx.msg.FromId, { rubs: newBal });
    addDailyProgress(ctx.msg.FromId, 'slot');
    if (newBal >= 1_000_000) awardAchievement(ctx.msg.FromId, 'millionaire', ctx.msg.PeerId);

    const bet15 = Math.floor(bet * 1.5);
    const bet05 = Math.floor(bet * 0.5);
    const colorArgL = colorArg.toLowerCase();
    const btns = [{ label: 'Повторить', command: `рулетка ${bet} ${colorArgL}`, color: 'secondary' }];
    if (bet15 >= 1 && bet15 <= newBal) btns.push({ label: 'Ставка x1.5', command: `рулетка ${bet15} ${colorArgL}`, color: 'secondary' });
    if (bet05 >= 1 && bet05 <= newBal) btns.push({ label: 'Ставка x0.5', command: `рулетка ${bet05} ${colorArgL}`, color: 'secondary' });
    btns.push({ label: 'Поставить ВСЁ', command: `рулетка все ${colorArgL}`, color: 'secondary' });

    resultText += '<br>💴 Рублей на счету: ' + formatMoney(newBal);
    await ctx.reply(resultText, { keyboard: api.keyboard([btns]) });
    return true;
  },

  // ============ PAY ============
  async pay(ctx) {
    const a = db.account(ctx.msg.FromId);
    const { targetId, targetStr, rest } = splitTarget(ctx.msg, ctx.args);
    const target = targetId || await api.resolveId(targetStr);
    const sumArg = rest[0];
    if (!target) return ctx.reply('Для передачи денег необходимо указать ID пользователя. Используйте: /pay [ID] [деньги]');
    if (target === ctx.msg.FromId) return ctx.reply('Для передачи денег необходимо указать ID пользователя. Используйте: /pay [ID] [деньги]');
    if (target < 0) return ctx.reply('Введён неправильный ID пользователя.');
    const amount = parseMoney(sumArg);
    if (amount <= 0 && !/все|всё/i.test(sumArg || '')) return ctx.reply('Вы не можете передавать валюту, значение которой меньше или равно нулю.');
    const finalAmount = /все|всё/i.test(sumArg) ? a.rubs : amount;
    if (finalAmount > a.rubs) return ctx.reply('У Вас недостаточно средств для проведения данной операции.<br><br>💴 Рублей на счету: ' + formatMoney(a.rubs));

    const targetA = db.account(target);
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs - finalAmount });
    db.setAccount(target, { rubs: targetA.rubs + finalAmount });
    addDailyProgress(ctx.msg.FromId, 'pay');
    const names = await api.getNames([target]);
    await ctx.reply(`Вы перевели ${api.mention(target, names[target] || 'получателю')} ${formatMoney(finalAmount)}<br><br>💴 Рублей на счету: ${formatMoney(a.rubs - finalAmount)}`);
    return true;
  },

  async перевод(ctx) { return cmds.pay(ctx); },

  // ============ ТОП (как в C# game_cmd_toprating) ============
  async топ(ctx) {
    const perPage = 10;
    const page = Math.max(1, parseInt(ctx.args[0]) || 1);
    const rows = db.topRating(200);
    if (!rows.length) return ctx.reply('Информация о лучших игроках не найдена.');
    const total = Math.ceil(rows.length / perPage) || 1;
    const pageRows = rows.slice((page - 1) * perPage, page * perPage);
    const names = await api.getNames(pageRows.map(r => r.userid));
    let text = `👑 Список лучших игроков по рейтингу (стр. ${page}/${total}):<br><br>`;
    pageRows.forEach((r, i) => {
      text += `${(page - 1) * perPage + i + 1}. ${api.mention(r.userid, names[r.userid] || 'Пользователь')} - ${r.rating} ⚖<br>`;
    });
    const nav = [];
    if (page > 1) nav.push({ label: '◀ Назад', command: `top ${page - 1}`, color: 'secondary' });
    if (page < total) nav.push({ label: 'Вперёд ▶', command: `top ${page + 1}`, color: 'secondary' });
    const kbRows = [];
    if (nav.length) kbRows.push(nav);
    kbRows.push([{ label: 'рубли', command: 'toprub 1', color: 'positive' }]);
    const kb = api.keyboard(kbRows);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  // ============ ТОПРУБ (как в C# game_cmd_toprub) ============
  async топруб(ctx) {
    const perPage = 10;
    const page = Math.max(1, parseInt(ctx.args[0]) || 1);
    const rows = db.topRubs(200);
    if (!rows.length) return ctx.reply('Информация о лучших игроках не найдена.');
    const total = Math.ceil(rows.length / perPage) || 1;
    const pageRows = rows.slice((page - 1) * perPage, page * perPage);
    const names = await api.getNames(pageRows.map(r => r.userid));
    let text = `💎 Список лучших игроков по рублям (стр. ${page}/${total}):<br><br>`;
    pageRows.forEach((r, i) => {
      text += `${(page - 1) * perPage + i + 1}. ${api.mention(r.userid, names[r.userid] || 'Пользователь')} - ${formatMoney(r.rubs)}<br>`;
    });
    const nav = [];
    if (page > 1) nav.push({ label: '◀ Назад', command: `toprub ${page - 1}`, color: 'secondary' });
    if (page < total) nav.push({ label: 'Вперёд ▶', command: `toprub ${page + 1}`, color: 'secondary' });
    const kbRows = [];
    if (nav.length) kbRows.push(nav);
    kbRows.push([{ label: 'рейтинг', command: 'top 1', color: 'positive' }]);
    const kb = api.keyboard(kbRows);
    await ctx.reply(text, { keyboard: kb });
    return true;
  },

  // ============ МАГАЗИН (как в C# game_cmd_shop) ============
  async shop(ctx) {
    const category = ctx.args[0];
    const id = parseInt(ctx.args[1]);

    const map = {
      cars: { emoji: '🚗', list: 'Список автомобилей', one: 'автомобиль', field: 'car' },
      boats: { emoji: '🛥', list: 'Список яхт', one: 'яхта', field: 'boat' },
      airplanes: { emoji: '✈', list: 'Список самолетов', one: 'самолет', field: 'airplane' },
      helicopters: { emoji: '🚁', list: 'Список вертолетов', one: 'вертолет', field: 'helicopter' },
      houses: { emoji: '🏘', list: 'Список домов', one: 'дом', field: 'house' },
      smartphones: { emoji: '📱', list: 'Список телефонов', one: 'телефон', field: 'smartphone' },
      computers: { emoji: '💻', list: 'Список компьютеров', one: 'компьютер', field: 'computer' },
    };

    if (!category) {
      const cats = Object.keys(SHOPS).map(k => `- ${k}`).join('<br>');
      return ctx.reply('🛒 Категории:<br><br>' + cats + '<br><br>Пример: !shop cars');
    }
    const info = map[category];
    const items = SHOPS[category];
    if (!info || !items) return ctx.reply('Категория не найдена.');

    if (!id) {
      let text = `🧳 ${info.list}:<br><br>`;
      items.forEach(it => { text += `${info.emoji} ${it.id}. ${it.name} (${formatMoney(it.price)})<br>`; });
      return ctx.reply(text + '<br>Купить: !shop ' + category + ' [ID]');
    }

    const item = getItem(category, id);
    if (!item) return ctx.reply(`Указанный ${info.one} не найден. Используйте: '!${category}' (без ковычек) для просмотра списка доступных.`);

    const a = db.account(ctx.msg.FromId);
    if (a.rubs < item.price) return ctx.reply('Ошибка. На вашем счету недостаточно рублей.<br><br>💰 Баланс: ' + formatMoney(a.rubs));

    const newBal = a.rubs - item.price;
    db.setAccount(ctx.msg.FromId, { rubs: newBal });
    db.exec(`INSERT INTO property (user_id) VALUES (@u) ON CONFLICT(user_id) DO NOTHING`, { u: ctx.msg.FromId });
    db.exec(`UPDATE property SET ${info.field} = @id WHERE user_id = @u`, { id: item.id, u: ctx.msg.FromId });
    if (a.level === 1 && category === 'cars') db.setAccount(ctx.msg.FromId, { level: 2 });
    addDailyProgress(ctx.msg.FromId, 'shop');
    if (category === 'cars') awardAchievement(ctx.msg.FromId, 'first_car', ctx.msg.PeerId);
    if (category === 'houses') awardAchievement(ctx.msg.FromId, 'homeowner', ctx.msg.PeerId);
    if (newBal >= 1_000_000) awardAchievement(ctx.msg.FromId, 'millionaire', ctx.msg.PeerId);
    await ctx.reply(`🚀 Вы успешно купили '${item.name}'.<br><br>💰 Ваш новый баланс: ${formatMoney(newBal)}`);
    return true;
  },

  // ============ ПРОДАЖА ИМУЩЕСТВА ============
  async продатьимущество(ctx) {
    const map = {
      cars: 'car', boats: 'boat', airplanes: 'airplane', helicopters: 'helicopter',
      houses: 'house', smartphones: 'smartphone', computers: 'computer',
    };
    const p = db.get(`SELECT * FROM property WHERE user_id = @u`, { u: ctx.msg.FromId });
    const cat = (ctx.args[0] || '').toLowerCase();
    if (!cat) {
      let text = '🏷 Ваше имущество для продажи (60% от цены):<br><br>';
      let any = false;
      if (p) {
        const titles = { cars: 'Автомобиль', boats: 'Яхта', airplanes: 'Самолет', helicopters: 'Вертолет', houses: 'Дом', smartphones: 'Телефон', computers: 'Компьютер' };
        for (const [c, f] of Object.entries(map)) {
          const item = getItem(c, p[f]);
          if (item) {
            any = true;
            text += `- ${c}: ${item.name} → ${formatMoney(Math.floor(item.price * 0.6))}<br>`;
          }
        }
      }
      if (!any) return ctx.reply('У вас нет имущества для продажи.');
      return ctx.reply(text + '<br>Продать: !sellprop [категория]');
    }
    const field = map[cat];
    if (!field) return ctx.reply('Неизвестная категория. Пример: !sellprop cars');
    if (!p || !p[field]) return ctx.reply('У вас нет имущества в этой категории.');
    const item = getItem(cat, p[field]);
    if (!item) return ctx.reply('Предмет не найден.');
    const sellPrice = Math.floor(item.price * 0.6);
    db.exec(`UPDATE property SET ${field} = 0 WHERE user_id = @u`, { u: ctx.msg.FromId });
    const acc = db.account(ctx.msg.FromId);
    db.setAccount(ctx.msg.FromId, { rubs: acc.rubs + sellPrice });
    await ctx.reply(`🏷 Вы продали '${item.name}' за ${formatMoney(sellPrice)}.<br>💰 Баланс: ${formatMoney(acc.rubs + sellPrice)}`);
    return true;
  },

  // ============ БАНК ============
  async банк(ctx) {
    const a = db.account(ctx.msg.FromId);
    const sub = (ctx.args[0] || '').toLowerCase();
    const bank = a.bank || 0;
    if (!sub || ['инфо', 'info', 'баланс'].includes(sub)) {
      return ctx.reply(
        `🏦 Ваш банковский вклад: ${formatMoney(bank)}<br>` +
        `Ставка: 2% в сутки (начисление автоматически).<br>` +
        `Дата последнего начисления: ${a.bank_date ? formatDate(a.bank_date) : '-'}<br><br>` +
        `Команды: /bank put [сумма], /bank take [сумма|все]`
      );
    }
    const amountRaw = ctx.args[1];
    const amount = /все|всё/i.test(amountRaw || '') ? (sub.startsWith('сн') || sub.startsWith('take') || sub === 'вывести' ? bank : a.rubs) : parseMoney(amountRaw);
    if (!amount || amount <= 0) return ctx.reply('Укажите положительную сумму. Пример: /bank put 1000');
    if (['put', 'положить', 'вклад', 'вложить'].includes(sub)) {
      if (amount > a.rubs) return ctx.reply('Недостаточно средств. Баланс: ' + formatMoney(a.rubs));
      db.setAccount(ctx.msg.FromId, {
        rubs: a.rubs - amount,
        bank: bank + amount,
        bank_date: bank > 0 && a.bank_date ? a.bank_date : nowStr()
      });
      awardAchievement(ctx.msg.FromId, 'banker', ctx.msg.PeerId);
      return ctx.reply(`🏦 Вы положили ${formatMoney(amount)} на вклад. Вклад: ${formatMoney(bank + amount)}`);
    }
    if (['take', 'снять', 'вывести'].includes(sub)) {
      if (amount > bank) return ctx.reply('На вкладе недостаточно средств. Вклад: ' + formatMoney(bank));
      db.setAccount(ctx.msg.FromId, { rubs: a.rubs + amount, bank: bank - amount });
      return ctx.reply(`🏦 Вы сняли ${formatMoney(amount)} со вклада. Вклад: ${formatMoney(bank - amount)}<br>💰 Баланс: ${formatMoney(a.rubs + amount)}`);
    }
    return ctx.reply('Команды банка: /bank put [сумма], /bank take [сумма|все], /bank info');
  },

  // ============ ЕЖЕДНЕВНЫЙ КВЕСТ ============
  async ежедневка(ctx) {
    const q = ensureDailyQuest(ctx.msg.FromId);
    const sub = (ctx.args[0] || '').toLowerCase();
    if (['забрать', 'claim', 'награда'].includes(sub)) {
      const res = claimDailyQuest(ctx.msg.FromId);
      if (res.ok) return ctx.reply(`✅ Ежедневный квест выполнен! Награда: ${formatMoney(res.quest.reward)}`);
      if (res.reason === 'already') return ctx.reply('Награда за сегодняшний квест уже получена. Новый квест появится завтра.');
      return ctx.reply(`Квест ещё не выполнен: ${dailyQuestText(res.quest)}`);
    }
    return ctx.reply(`📜 Ежедневный квест: ${dailyQuestText(q)}<br><br>Когда выполните - напишите !ежедневка забрать`);
  },

  // ============ ДОСТИЖЕНИЯ ============
  async достижения(ctx) {
    const owned = new Map(listAchievements(ctx.msg.FromId).map(a => [a.code, a]));
    let text = '🏆 Достижения:<br><br>';
    for (const [code, info] of Object.entries(ACHIEVEMENTS)) {
      const have = owned.get(code);
      text += `${have ? '✅' : '🔒'} ${info.name} - ${info.desc}${have ? ` (${formatDate(have.date_get)})` : ''}<br>`;
    }
    await ctx.reply(text);
    return true;
  },

  // ============ ИМУЩЕСТВО (как в C# game_cmd_property) ============
  async property(ctx) {
    const p = db.get(`SELECT * FROM property WHERE user_id = @u`, { u: ctx.msg.FromId });
    if (!p) return ctx.reply('К сожалению, у вас нет никакого имущества. Вы можете купить его - !магазин');
    const map = {
      cars: 'car', boats: 'boat', airplanes: 'airplane', helicopters: 'helicopter',
      houses: 'house', smartphones: 'smartphone', computers: 'computer',
    };
    const names = { car: 'Машина', boat: 'Яхта', airplane: 'Самолет', helicopter: 'Вертолет', house: 'Дом', smartphone: 'Телефон', computer: 'Компьютер' };
    const emojis = { car: '🚗', boat: '🛥', airplane: '🛩', helicopter: '🚁', house: '🏠', smartphone: '📱', computer: '🖥' };
    let text = '🚀 Ваше имущество:<br><br>';
    let has = false;
    for (const [cat, field] of Object.entries(map)) {
      const item = getItem(cat, p[field]);
      const val = item ? item.name : 'нет';
      text += `${emojis[field]} ${names[field]} - ${val}<br>`;
      if (item) has = true;
    }
    if (!has) return ctx.reply('К сожалению, у вас нет никакого имущества. Вы можете купить его - !магазин');
    await ctx.reply(text);
    return true;
  },

  // ============ БРАКИ (как в C# game_cmd_marry / accept / dec) ============
  async брак(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(ctx.msg.ReplyMessage?.from_id || targetStr);
    if (!target || target === ctx.msg.FromId) return ctx.reply('Используйте: !брак [ID/ссылка]<br>Вместо ID или ссылки вы можете переслать сообщение пользователя, к которому хотите применить команду.');
    if (getMarriage(ctx.msg.PeerId, ctx.msg.FromId)) {
      const kb = api.keyboard([[{ label: 'РАЗВОД', command: 'divorce', color: 'negative' }]]);
      return ctx.reply('Вы уже состоите в браке. Используйте !развестись для развода, либо нажмите на кнопку ниже.', { keyboard: kb });
    }
    if (target < 0) return ctx.reply('Заключить брак с сообществом нельзя.');
    const targetUser = db.member(ctx.msg.PeerId, target);
    if (!targetUser) return ctx.reply('К сожалению, указанный пользователь не найден.');
    if (getMarriage(ctx.msg.PeerId, target)) return ctx.reply('Пользователь уже состоит в браке.');

    cache.set(`marry_offer_${ctx.msg.FromId}`, target, 5);
    const kb = api.keyboard([[
      { label: 'ПРИНЯТЬ', command: `acceptmarry id${ctx.msg.FromId}`, color: 'positive' },
      { label: 'ОТКАЗАТЬ', command: `delmarry id${ctx.msg.FromId}`, color: 'negative' }
    ]]);
    const names = await api.getNames([target, ctx.msg.FromId]);
    await ctx.reply(
      `${api.mention(target, names[target] || 'Пользователь')}, согласны ли Вы вступить в брак с ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователем')}?<br><br>💞 Если да, то просто нажмите на зелёную кнопку. Если нет - на красную.`,
      { keyboard: kb, disable_mentions: false }
    );
    return true;
  },

  async acceptmarry(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('К сожалению, указанный пользователь не найден.');
    if (getMarriage(ctx.msg.PeerId, ctx.msg.FromId)) {
      const kb = api.keyboard([[{ label: 'РАЗВОД', command: 'divorce', color: 'negative' }]]);
      return ctx.reply('Вы уже состоите в браке. Используйте !развестись для развода, либо нажмите на кнопку ниже.', { keyboard: kb });
    }
    if (target < 0) return ctx.reply('Заключить брак с сообществом нельзя.');
    const targetUser = db.member(ctx.msg.PeerId, target);
    if (!targetUser) return ctx.reply('К сожалению, указанный пользователь не найден.');
    if (getMarriage(ctx.msg.PeerId, target)) return ctx.reply('Пользователь уже состоит в браке.');

    const offer = cache.get(`marry_offer_${target}`);
    if (!offer || offer !== ctx.msg.FromId) return ctx.reply('Этот пользователь не предлагал вам вступить в брак, либо прошло более пяти минут.');

    db.exec(`INSERT INTO marriages (peer_id, husband, wife) VALUES (@p, @h, @w)`, { p: ctx.msg.PeerId, h: target, w: ctx.msg.FromId });
    cache.delete(`marry_offer_${target}`);
    awardAchievement(target, 'married', ctx.msg.PeerId);
    awardAchievement(ctx.msg.FromId, 'married', ctx.msg.PeerId);
    const names = await api.getNames([target, ctx.msg.FromId]);
    await ctx.reply(`💘 ${api.mention(target, names[target] || '-')} и ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || '-')} заключили брачный союз! 💘`, { disable_mentions: false });
    return true;
  },

  async delmarry(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('К сожалению, указанный пользователь не найден.');
    const offer = cache.get(`marry_offer_${target}`);
    if (!offer || offer !== ctx.msg.FromId) return ctx.reply('Этот пользователь не предлагал вам вступить в брак, либо прошло более пяти минут.');
    const names = await api.getNames([target, ctx.msg.FromId]);
    await ctx.reply(`💔 ${api.mention(target, names[target] || '-')}, ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || '-')} отказался(ась) вступать в брачный союз..`, { disable_mentions: false });
    cache.delete(`marry_offer_${target}`);
    return true;
  },

  async divorce(ctx) {
    const m = getMarriage(ctx.msg.PeerId, ctx.msg.FromId);
    if (!m) return ctx.reply('Вы не находитесь в браке.');
    const targetId = m.husband === ctx.msg.FromId ? m.wife : m.husband;
    const names = await api.getNames([targetId, ctx.msg.FromId]);
    await ctx.reply(`💔 ${api.mention(targetId, names[targetId] || '-')} и ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || '-')} развелись.. 💔`, { disable_mentions: false });
    db.exec(`DELETE FROM marriages WHERE peer_id = @p AND (husband = @h OR wife = @w)`, { p: ctx.msg.PeerId, h: ctx.msg.FromId, w: ctx.msg.FromId });
    return true;
  },

  async браки(ctx) {
    const rows = db.all(`SELECT * FROM marriages WHERE peer_id = @p`, { p: ctx.msg.PeerId });
    if (!rows.length) return ctx.reply('💔 В данной беседе нет зарегистрированных браков 💔');
    const ids = [...new Set(rows.flatMap(r => [r.husband, r.wife]))];
    const names = await api.getNames(ids);
    let text = 'Список зарегистрированных браков в этой беседе:<br><br>';
    rows.forEach((r, i) => {
      text += `💞 ${i + 1}. ${api.mention(r.husband, names[r.husband] || '-')} ❤ ${api.mention(r.wife, names[r.wife] || '-')}<br>`;
    });
    await ctx.reply(text);
    return true;
  },

  // ============ РАБЫ (как в C# game_cmd_slaves) ============
  async рабы(ctx) {
    const [targetStr] = ctx.args;
    const owner = targetStr ? await api.resolveId(targetStr) : ctx.msg.FromId;
    if (!owner) return ctx.reply('Пользователь не найден.');
    const slaves = getSlaves(owner);
    const myOwner = getSlave(owner);

    let text = '';
    if (myOwner && myOwner.owner) {
      const names = await api.getNames([myOwner.owner]);
      text += `Владелец пользователя: ${api.mention(myOwner.owner, names[myOwner.owner] || '-')}<br>`;
    } else if (owner === ctx.msg.FromId) text += 'Вы свободны.<br>';
    else text += 'Пользователь свободен.<br>';

    text += `Стоимость: ${formatMoney(myOwner?.cost || 1000)}<br><br>`;

    if (!slaves.length) {
      if (owner !== ctx.msg.FromId) return ctx.reply(text + 'Пользователь не имеет своих рабов.');
      return ctx.reply(text + 'Вы не имеете своих рабов.<br>Купите рабов: /купитьраба (/buyslave)');
    }
    const ids = slaves.map(s => s.user_id);
    const names = await api.getNames(ids);
    text += (owner !== ctx.msg.FromId ? "У пользователя в рабстве '" : "У вас в рабстве '") + slaves.length + "' человек:<br><br>";
    slaves.forEach((s, i) => {
      const armour = s.armour && new Date(s.armour) > new Date() ? `Нельзя купить до ${formatDate(s.armour)}.` : '';
      text += `${i + 1}. ${api.mention(s.user_id, names[s.user_id] || '-')} - ${s.job} (${formatMoney(s.job_pay)} в час). Стоимость: ${formatMoney(s.cost)}. ${armour}<br>`;
    });
    await ctx.reply(text + '<br><br>Купите рабов: /купитьраба (/buyslave)<br>Продайте рабов: /продатьраба (/sellslave)<br>Назначьте работу: /датьработу<br>Прокачайте раба: /прокачатьраба<br>Накиньте цепи на раба: /цепи');
    return true;
  },

  async buyslave(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target || target === ctx.msg.FromId) return ctx.reply('Необходимо указать ID пользователя.');

    const slave = getSlave(target);
    if (!slave) return ctx.reply('Пользователь не найден.');
    if (slave.owner === ctx.msg.FromId) return ctx.reply('Этот пользователь уже принадлежит вам.');
    if (slave.armour && new Date(slave.armour) > new Date()) return ctx.reply('Вы не можете купить пользователя, поскольку он имеет цепи до ' + formatDate(slave.armour) + '.');

    const a = db.account(ctx.msg.FromId);
    if (a.rubs < slave.cost) return ctx.reply(`К сожалению, у вас недостаточно рублей для покупки.<br>Необходимо для покупки: ${formatMoney(slave.cost)}<br>На вашем счету: ${formatMoney(a.rubs)}`);
    if (a.accept_ls !== 1) return ctx.reply('Я не могу писать вам личные сообщения.<br>🌐 Перейдите ко мне на страницу, напишите мне в личные сообщения и попробуйте ещё раз.');

    const oldOwner = slave.owner;
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs - slave.cost });
    db.exec(`UPDATE slaves SET owner = @o, cost = @c WHERE user_id = @u`, { o: ctx.msg.FromId, c: Math.floor(slave.cost * 1.3), u: target });
    awardAchievement(ctx.msg.FromId, 'slave_owner', ctx.msg.PeerId);

    const names = await api.getNames([target, ctx.msg.FromId]);
    await ctx.reply(`${api.mention(target, names[target] || '-')} получил нового владельца.<br>Новый владелец: ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || '-')}`, { disable_mentions: false });
    if (oldOwner) {
      await api.sendMessage(oldOwner, `${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || '-')} выкупил у вас ${api.mention(target, names[target] || '-')}.`).catch(()=>{});
    }
    return true;
  },

  async sellslave(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('Необходимо указать ID пользователя.');
    const slave = getSlave(target);
    if (!slave || slave.owner !== ctx.msg.FromId) return ctx.reply(`[id${ctx.msg.FromId}|Вы] не владеете указанным пользователем.`);

    const cost = Math.floor(slave.cost / 2);
    const a = db.account(ctx.msg.FromId);
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs + cost });
    db.exec(`UPDATE slaves SET owner = 0 WHERE user_id = @u`, { u: target });
    const names = await api.getNames([ctx.msg.FromId, target]);
    await ctx.reply(`${names[ctx.msg.FromId] || '-'} продал ${names[target] || '-'}.`, { disable_mentions: false });
    return true;
  },

  async upslave(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('Необходимо указать ID пользователя.');
    const slave = getSlave(target);
    if (!slave || slave.owner !== ctx.msg.FromId) return ctx.reply('Вы не владеете данным пользователем.');

    const digitCost = slave.cost + Math.floor(slave.cost * 0.3);
    const a = db.account(ctx.msg.FromId);
    if (a.rubs < digitCost) return ctx.reply(`К сожалению, у вас недостаточно рублей для покупки.<br>Необходимо для повышения: ${formatMoney(digitCost)}<br>На вашем счету: ${formatMoney(a.rubs)}`);

    const maxJob = 10_000_000;
    const newPay = slave.job_pay >= maxJob
      ? slave.job_pay + Math.floor(slave.job_pay / 1000)
      : slave.job_pay + Math.floor(slave.job_pay * 0.2);

    db.setAccount(ctx.msg.FromId, { rubs: a.rubs - digitCost });
    db.exec(`UPDATE slaves SET cost = @c, job_pay = @p WHERE user_id = @u`, { c: digitCost, p: newPay, u: target });
    await ctx.reply('Теперь ваш раб будет работать больше и приносить больше денег.');
    return true;
  },

  async slavepay(ctx) {
    const slaves = getSlaves(ctx.msg.FromId);
    if (!slaves.length) return ctx.reply('Вы не имеете своих рабов.<br>Купите рабов: /купитьраба (/buyslave)');
    const key = `slavepay_${ctx.msg.FromId}`;
    const last = cache.get(key);
    if (last && Date.now() - last < 3600_000)
      return ctx.reply('Вы уже собирали прибыль. Следующий раз будет доступен: ' + formatDate(new Date(last + 3600_000).toISOString()));

    let sum = 0;
    for (const s of slaves) sum += s.job_pay;
    const a = db.account(ctx.msg.FromId);
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs + sum });
    cache.set(key, Date.now(), 60);
    await ctx.reply(`Вы успешно получили ${formatMoney(sum)}.<br>Следующий раз доступен ${formatDate(new Date(Date.now() + 3600_000).toISOString())}`);
    return true;
  },

  async slaveexit(ctx) {
    const slave = getSlave(ctx.msg.FromId);
    if (!slave || !slave.owner) return ctx.reply(`[id${ctx.msg.FromId}|Вы] уже свободны.`);
    if (slave.armour && new Date(slave.armour) > new Date()) return ctx.reply('Вы не можете выкупиться, поскольку вы имеете цепи до ' + formatDate(slave.armour) + '.');

    const a = db.account(ctx.msg.FromId);
    if (a.rubs < slave.cost) return ctx.reply('На вашем счету недостаточно средств. Необходимо для выкупа: ' + formatMoney(slave.cost));
    const oldOwner = slave.owner;
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs - slave.cost });
    db.exec(`UPDATE slaves SET owner = 0 WHERE user_id = @u`, { u: ctx.msg.FromId });
    const names = await api.getNames([ctx.msg.FromId, oldOwner]);
    const myName = names[ctx.msg.FromId] || 'Пользователь';
    await ctx.reply(`${myName} больше не раб ${names[oldOwner] || '-'}.`, { disable_mentions: false });
    if (oldOwner) await api.sendMessage(oldOwner, `${myName} выкупился.`).catch(()=>{});
    return true;
  },

  async jobslave(ctx) {
    const [targetStr, ...jobArr] = ctx.args;
    const target = await api.resolveId(targetStr);
    const job = jobArr.join(' ');
    if (!target || !job) return ctx.reply('Необходимо указать ID пользователя.');
    const slave = getSlave(target);
    if (!slave || slave.owner !== ctx.msg.FromId) return ctx.reply('Вы не владеете данным пользователем.');
    const a = db.account(ctx.msg.FromId);
    if (a.accept_ls !== 1) return ctx.reply('Я не могу писать вам личные сообщения.<br>🌐 Перейдите ко мне на страницу, напишите мне в личные сообщения и попробуйте ещё раз.');
    db.exec(`UPDATE slaves SET job = @j WHERE user_id = @u`, { j: job, u: target });
    const names = await api.getNames([ctx.msg.FromId, target]);
    await ctx.reply(`${names[target] || '-'} получил новую работу`, { disable_mentions: false });
    if (target) await api.sendMessage(target, `${names[ctx.msg.FromId] || 'Владелец'} назначил вам работу '${job}'.`).catch(()=>{});
    return true;
  },

  async armourslave(ctx) {
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('Необходимо указать ID пользователя.');
    const slave = getSlave(target);
    if (!slave || slave.owner !== ctx.msg.FromId) return ctx.reply('Вы не владеете данным пользователем.');
    if (slave.armour && new Date(slave.armour) > new Date()) return ctx.reply('Пользователь уже имеет цепи до ' + formatDate(slave.armour) + '.');

    const my = getSlave(ctx.msg.FromId);
    if (!my || my.armours < 1) return ctx.reply("Вы не имеете цепей. Их можно получить прокручивая рулетку в комментариях под любым постом группы, где не раздаются другие призы.<br>Просто напишите 'Рулетка' без кавычек.");
    db.exec(`UPDATE slaves SET armours = armours - 1 WHERE user_id = @u`, { u: ctx.msg.FromId });
    db.exec(`UPDATE slaves SET armour = @d WHERE user_id = @u`, { d: addMinutes(720), u: target });
    await ctx.reply('Теперь ваш раб будет под защитой 12 часов.');
    return true;
  },

  // ============ ОБМЕН (как в C# game_cmd_transfer / transfertwo) ============
  async transfer(ctx) {
    const a = db.account(ctx.msg.FromId);
    const amount = parseMoney(ctx.args[0]);
    if (amount <= 0) return ctx.reply('Для обмена валюты необходимо указать сколько ЕВРО вы меняете на рубли.<br>Пример: /transfer 100');
    if (a.euros < amount) return ctx.reply('У Вас недостаточно средств для проведения данной операции.<br><br>💴 Евро на счету: ' + formatEuro(a.euros));
    if (amount < 50) return ctx.reply('Минимальная сумма для перевода - 50 евро.');

    const rubs = Math.floor(amount * config.euroCourse);
    cache.set(`transfer_${ctx.msg.FromId}`, { amount, rubs }, 5);
    const kb = api.keyboard([[{ label: 'обменять', command: 'transfertwo ' + amount, color: 'negative' }]]);
    await ctx.reply(`Текущий курс: €1 = ${config.euroCourse}₽<br><br>💴 Станет рублей на вашем счету: ${formatMoney(a.rubs + rubs)}`, { keyboard: kb });
    return true;
  },

  async transfertwo(ctx) {
    const amount = parseMoney(ctx.args[0]);
    if (amount <= 0) return ctx.reply('Укажите положительную сумму для обмена.');
    if (amount < 50) return ctx.reply('Минимальная сумма для перевода - 50 евро.');
    const a = db.account(ctx.msg.FromId);
    if (a.euros < amount) return ctx.reply('У Вас недостаточно средств для проведения данной операции.<br><br>💴 Евро на счету: ' + formatEuro(a.euros));
    const rubs = Math.floor(amount * config.euroCourse);
    db.setAccount(ctx.msg.FromId, { euros: a.euros - amount, rubs: a.rubs + rubs });
    cache.delete(`transfer_${ctx.msg.FromId}`);
    await ctx.reply(`Вы потратили ${formatEuro(amount)} по курсу €1 = ${config.euroCourse}₽<br>Приобретено ${rubs} рублей.<br><br>💴 На вашем счету с рублями: ${formatMoney(a.rubs + rubs)}`);
    return true;
  },

  // ============ СТРАНЫ (как в C# game_cmd_setcountry / getcountries) ============
  async страна(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply('Вы не имеете гражданства. Для его получения воспользуйтесь командой !гражданство<br><br>Просмотр списка доступных стран: !страны');
    const c = db.get(`SELECT * FROM countries WHERE id = @id`, { id: a.country });
    if (!c) return ctx.reply('Страна не найдена.');
    const names = await api.getNames([c.owner]);
    await ctx.reply(`💫 ID страны: ${c.id}<br>🌍 Полное название: ${c.name}<br>💴 Казна (рубли): ${formatMoney(c.rubles)}<br>🔱 Президент: ${api.mention(c.owner, names[c.owner] || '-')}<br>🐩 Численность: ${c.members}<br>🌏 Площадь: ${c.area} км²<br>💸 Подоходный налог: ${c.tax_income}%<br>💸 Налог на добавленную стоимость: ${c.tax_vat}%<br>💸 Имущественный налог: ${c.tax_services}%<br>💸 Налог на казино: ${c.tax_kazino}%`);
    return true;
  },

  async гражданство(ctx) {
    const raw = ctx.args.join(' ').trim();
    if (!raw) return ctx.reply('Необходимо указать название страны, либо её ID.');
    let c;
    if (/^\d+$/.test(raw)) {
      c = db.get(`SELECT * FROM countries WHERE id = @id`, { id: parseInt(raw) });
    } else {
      c = db.get(`SELECT * FROM countries WHERE lower(name) = lower(@n) OR lower(short_name) = lower(@n)`, { n: raw });
    }
    if (!c) return ctx.reply('Страны с таким названием/ID не существует. Используйте !страны для просмотра списка доступных.');
    const id = c.id;
    const a = db.account(ctx.msg.FromId);
    if (a.country && a.country !== id) db.exec(`UPDATE countries SET members = members - 1 WHERE id = @id`, { id: a.country });
    if (a.country !== id) db.exec(`UPDATE countries SET members = members + 1 WHERE id = @id`, { id });
    db.setAccount(ctx.msg.FromId, { country: id });
    const names = await api.getNames([c.owner]);
    const membersNow = a.country === id ? c.members : c.members + 1;
    await ctx.reply(`🌍 Вы получили гражданство '${c.name}'. В предыдущей стране Вас лишили гражданства.<br>🔱 Президент: ${api.mention(c.owner, names[c.owner] || '-')}<br>🐩 Численность: ${membersNow}<br>`);
    return true;
  },

  async страны(ctx) {
    const rows = db.all(`SELECT * FROM countries ORDER BY members DESC`);
    if (!rows.length) return ctx.reply('К сожалению, список стран не найден.');
    let text = 'Список доступных стран:<br><br>';
    rows.forEach(c => { text += `№ ${c.id}. ${c.name} | ${c.members} участников.<br>`; });
    await ctx.reply(text);
    return true;
  },

  // ============ ВЫБОРЫ (как в C# game_cmd_golosovat / getpresident / golos_pres / ballotyri) ============
  async выборы(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства. Используйте '!гражданство' для вступления в страну.");
    const candidates = db.electionCandidates(a.country);
    if (!candidates.length) return ctx.reply("🤖 В вашей стране нет кандидатов на пост президента.<br><br>Вы можете попробовать себя в роли президента - '!баллотироваться'");
    const ids = candidates.map(c => c.user_id);
    const names = await api.getNames(ids);
    let text = '🤵 Кандидаты на пост президента страны:<br><br>';
    const buttons = [];
    candidates.forEach((c, i) => {
      text += `${i + 1}. ${api.mention(c.user_id, names[c.user_id] || '-')} - ${c.votes} голосов.<br>`;
      if (i < 10) buttons.push({ label: (names[c.user_id] || 'Кандидат').split(' ')[0].slice(0, 12), command: `getpresident id${c.user_id}`, color: 'secondary' });
    });
    const rows = [];
    for (let i = 0; i < buttons.length; i += 4) rows.push(buttons.slice(i, i + 4));
    await ctx.reply(text + '<br>Выберите кандидата для просмотра кампании или напишите !голосовать [ID].', rows.length ? { keyboard: api.keyboard(rows) } : {});
    return true;
  },

  async getpresident(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства. Используйте '!гражданство' для вступления в страну.");
    const candidates = db.electionCandidates(a.country);
    if (!candidates.length) return ctx.reply("🤖 В вашей стране нет кандидатов на пост президента.<br><br>Вы можете попробовать себя в роли президента - '!баллотироваться'");
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('❗ Не указан ID кандидата в президенты.');
    const cand = db.electionCandidate(a.country, target);
    if (!cand) return ctx.reply('❗ Выбранный вами кандидат не найден');
    const names = await api.getNames([target]);
    const country = db.country(a.country);
    const kb = api.keyboard([[{ label: 'голосовать', command: `golos id${target}`, color: 'primary' }]]);
    await ctx.reply(
      `🤴 ${api.mention(target, names[target] || '-')} - кандидат в президенты страны '${country.name}'.<br><br>👀 За него отдали голосов: ${cand.votes} людей.<br>💭 Предвыборная кампания: ${cand.text || 'не указана'}<br>Вы также можете попробовать себя в роли президента - '!баллотироваться'`,
      { keyboard: kb }
    );
    return true;
  },

  async golos(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства. Используйте '!гражданство' для вступления в страну.");
    const [targetStr] = ctx.args;
    const target = await api.resolveId(targetStr);
    if (!target) return ctx.reply('❗ Не указан ID кандидата в президенты.');

    if (db.electionHasVote(a.country, ctx.msg.FromId)) return ctx.reply('Вы уже принимали участие в голосовании!');
    const cand = db.electionCandidate(a.country, target);
    if (!cand) return ctx.reply('❗ Выбранный вами кандидат не найден');

    db.electionVoteAdd(a.country, ctx.msg.FromId, target);
    db.exec(`UPDATE elections_candidates SET votes = votes + 1 WHERE country_id = @c AND user_id = @u`, { c: a.country, u: target });
    const updated = db.electionCandidate(a.country, target);
    awardAchievement(ctx.msg.FromId, 'voter', ctx.msg.PeerId);

    const names = await api.getNames([target]);
    const country = db.country(a.country);
    await ctx.reply(`🤴 Вы отдали свой голос за ${api.mention(target, names[target] || '-')} - '${country.name}'.<br><br>👀 За него отдали голосов: ${updated.votes} людей.<br>💭 Предвыборная кампания: ${updated.text || 'не указана'}<br><br>Вы также можете попробовать себя в роли президента - '!баллотироваться'`);
    return true;
  },

  async баллотироваться(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства. Используйте '!гражданство' для вступления в страну.");

    if (db.electionCandidate(a.country, ctx.msg.FromId)) return ctx.reply('🤖 Вы уже находитесь в списке кандидатов.');

    const text = ctx.args.join(' ');
    if (!text) return ctx.reply('❗ Укажите свою предвыборную кампанию (описание), !баллотироваться [ТЕКСТ]');

    if (a.rubs < 25_000_000) return ctx.reply('❗ Стоимость участия в выборах - 25 миллионов рублей. Однако, на вашем счету недостаточно средств.');
    if (a.accept_ls !== 1) return ctx.reply('🌐 Перейдите ко мне на страницу, напишите мне в личные сообщения и попробуйте ещё раз.');

    cache.set(`predvibor_${ctx.msg.FromId}`, { id: ctx.msg.FromId, country: a.country, text, voices: 0 }, 5);
    const kb = api.keyboard([[{ label: 'ДА', command: 'ball_two', color: 'negative' }]]);
    await ctx.reply('🤴 Обратите внимание, стоимость участия в выборах - 25 миллионов рублей.<br><br>Если вы полностью согласны, нажмите на кнопку ниже.', { keyboard: kb });
    return true;
  },

  async ball_two(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства. Используйте '!гражданство' для вступления в страну.");
    const saved = cache.get(`predvibor_${ctx.msg.FromId}`);
    if (!saved || saved.id !== ctx.msg.FromId || saved.country !== a.country) return ctx.reply('🤖 Время подтверждения истекло, заполните заявку заново и подтвердите в течение 5 минут.');
    if (a.rubs < 25_000_000) return ctx.reply('❗ Стоимость участия в выборах - 25 миллионов рублей. Однако, на вашем счету недостаточно средств.');
    if (db.electionCandidate(a.country, ctx.msg.FromId)) return ctx.reply('🤖 Вы уже находитесь в списке кандидатов.');

    db.electionAddCandidate(a.country, ctx.msg.FromId, saved.text);
    cache.delete(`predvibor_${ctx.msg.FromId}`);
    db.setAccount(ctx.msg.FromId, { rubs: a.rubs - 25_000_000 });
    await ctx.reply('📜 Вы успешно записаны в кандидаты на пост президента.');
    return true;
  },

  async итогивыборов(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply("❗ У вас нет государства.");
    const country = db.country(a.country);
    if (!country) return ctx.reply('Страна не найдена.');
    if (country.owner !== ctx.msg.FromId && !config.owners.includes(ctx.msg.FromId))
      return ctx.reply('Завершить выборы может только действующий президент страны.');
    const candidates = db.electionCandidates(a.country);
    if (!candidates.length) return ctx.reply('Кандидатов нет.');
    const best = candidates[0];
    if (candidates.length > 1 && candidates[1].votes === best.votes)
      return ctx.reply('Ничья между кандидатами - выборы не могут быть завершены. Проведите дополнительное голосование.');
    db.setCountry(a.country, { owner: best.user_id });
    db.electionClear(a.country);
    awardAchievement(best.user_id, 'president', ctx.msg.PeerId);
    const names = await api.getNames([best.user_id]);
    await ctx.reply(`🗳 Выборы завершены! Новый президент страны '${country.name}': ${api.mention(best.user_id, names[best.user_id] || 'Пользователь')} (${best.votes} голосов).`);
    return true;
  },

  // ============ КАЗНА / НАЛОГИ ============
  async казна(ctx) {
    const a = db.account(ctx.msg.FromId);
    if (!a.country) return ctx.reply('У вас нет гражданства.');
    const c = db.country(a.country);
    if (!c) return ctx.reply('Страна не найдена.');
    const sub = (ctx.args[0] || '').toLowerCase();
    if (['снять', 'вывести', 'take'].includes(sub)) {
      if (c.owner !== ctx.msg.FromId && !config.owners.includes(ctx.msg.FromId))
        return ctx.reply('Снять деньги из казны может только президент страны.');
      const amount = parseMoney(ctx.args[1]);
      if (amount <= 0) return ctx.reply('Укажите сумму. Пример: !казна снять 1000');
      if (amount > c.rubles) return ctx.reply('В казне недостаточно средств: ' + formatMoney(c.rubles));
      db.exec(`UPDATE countries SET rubles = rubles - @s WHERE id = @id`, { s: amount, id: c.id });
      db.setAccount(ctx.msg.FromId, { rubs: a.rubs + amount });
      return ctx.reply(`🏛 Из казны снято ${formatMoney(amount)}. Остаток: ${formatMoney(c.rubles - amount)}`);
    }
    await ctx.reply(
      `🏛 Казна страны '${c.name}': ${formatMoney(c.rubles)}<br>` +
      `Налоги: подоходный ${c.tax_income}%, НДС ${c.tax_vat}%, услуги ${c.tax_services}%, казино ${c.tax_kazino}%<br>` +
      `Последний сбор налогов: ${c.date_tax ? formatDate(c.date_tax) : '-'}<br>` +
      `Снять президенту: !казна снять [сумма]`
    );
    return true;
  },
};

async function profileCmd(ctx) {
  let target = ctx.msg.ReplyMessage?.from_id;
  if (!target) {
    if (ctx.args[0]) {
      target = await api.resolveId(ctx.args[0]);
      if (!target) return ctx.reply('Пользователь не найден.');
    } else target = ctx.msg.FromId;
  }
  const a = db.account(target);
  const names = await api.getNames([target]);
  const nick = names[target] || 'Пользователь';
  const country = a.country ? (db.get(`SELECT name FROM countries WHERE id = @id`, { id: a.country })?.name || '-') : 'без гражданства';
  const slaveAccount = db.get(`SELECT * FROM slaves WHERE user_id = @u`, { u: target });
  const slaves = db.all(`SELECT COUNT(*) as c FROM slaves WHERE owner = @o`, { o: target })[0]?.c || 0;

  await ctx.reply(
    `💫 ID: ${target}<br>` +
    `🌍 Страна: ${country}<br>` +
    `💴 Рублей: ${formatMoney(a.rubs)}<br>` +
    `💵 Долларов: ${formatDoll(a.dollars)}<br>` +
    `💷 Евро: ${formatEuro(a.euros)}<br>` +
    `💉 Энергия: ${a.energy}/10<br>` +
    `👑 Рейтинг: ${a.rating}<br>` +
    `💠 Уровень: ${a.level}<br>` +
    `👹 Цепей для рабов: ${slaveAccount?.armours || 0}<br>` +
    `👽 Рабов: ${slaves}<br>`
  );
  return true;
}

export async function handle(ctx) {
  const map = {
    profile: cmds.profile, prof: cmds.prof, проф: cmds.проф, профиль: cmds.профиль,
    баланс: cmds.баланс, balance: cmds.баланс,
    бонус: cmds.бонус, bonus: cmds.бонус,
    казино: cmds.казино, казик: cmds.казино, casino: cmds.казино,
    рулетка: cmds.рулетка, рулет: cmds.рулетка, roulette: cmds.рулетка,
    pay: cmds.pay, перевод: cmds.перевод, перевести: cmds.перевод,
    топ: cmds.топ, top: cmds.топ,
    топруб: cmds.топруб, toprub: cmds.топруб,
    shop: cmds.shop, property: cmds.property,
    продатьимущество: cmds.продатьимущество, sellprop: cmds.продатьимущество,
    sellproperty: cmds.продатьимущество, продатьимущ: cmds.продатьимущество,
    банк: cmds.банк, bank: cmds.банк,
    ежедневка: cmds.ежедневка, ежедневныйквест: cmds.ежедневка,
    daily: cmds.ежедневка, dailyquest: cmds.ежедневка,
    достижения: cmds.достижения, achievements: cmds.достижения, ачивки: cmds.достижения,
    итогивыборов: cmds.итогивыборов, finish_elections: cmds.итогивыборов, elections_finish: cmds.итогивыборов,
    казна: cmds.казна, treasury: cmds.казна,
    брак: cmds.брак, marry: cmds.брак,
    acceptmarry: cmds.acceptmarry,
    delmarry: cmds.delmarry,
    divorce: cmds.divorce, развод: cmds.divorce,
    браки: cmds.браки, marrylist: cmds.браки,
    рабы: cmds.рабы, slaves: cmds.рабы,
    buyslave: cmds.buyslave, купитьраба: cmds.buyslave,
    sellslave: cmds.sellslave, продать: cmds.sellslave,
    upslave: cmds.upslave, прокачать: cmds.upslave,
    slavepay: cmds.slavepay,
    slaveexit: cmds.slaveexit,
    jobslave: cmds.jobslave, датьработу: cmds.jobslave,
    armourslave: cmds.armourslave, цепи: cmds.armourslave,
    transfer: cmds.transfer, обмен: cmds.transfer,
    transfertwo: cmds.transfertwo,
    страна: cmds.страна, country: cmds.страна, mycountry: cmds.страна,
    гражданство: cmds.гражданство, setcountry: cmds.гражданство,
    страны: cmds.страны, countries: cmds.страны,
    выборы: cmds.выборы, голосовать: cmds.выборы, golosovat: cmds.выборы,
    проголосовать: cmds.выборы, кандидаты: cmds.выборы, президенты: cmds.выборы,
    getpresident: cmds.getpresident,
    golos: cmds.golos,
    баллотироваться: cmds.баллотироваться, ballotyri: cmds.баллотироваться,
    ball_two: cmds.ball_two,
  };
  if (map[ctx.command]) {
    const peer = db.peer(ctx.msg.PeerId);
    if (peer.set_games === 0) return true;
    await map[ctx.command](ctx);
    return true;
  }
  return false;
}