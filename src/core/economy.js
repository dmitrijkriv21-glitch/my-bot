import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { cache } from './cache.js';
import { nowStr, formatMoney } from './utils.js';

export const ACHIEVEMENTS = {
  first_win:       { name: 'Первая победа',          desc: 'Сорвать куш в казино' },
  millionaire:     { name: 'Миллионер',              desc: 'Иметь 1 000 000 ₽ на счету' },
  married:         { name: 'Семьянин',               desc: 'Вступить в брак' },
  slave_owner:     { name: 'Рабовладелец',           desc: 'Купить первого раба' },
  first_car:       { name: 'Автолюбитель',           desc: 'Купить первый автомобиль' },
  homeowner:       { name: 'Домовладелец',           desc: 'Купить жильё' },
  banker:          { name: 'Вкладчик',               desc: 'Положить деньги в банк' },
  voter:           { name: 'Избиратель',             desc: 'Проголосовать на выборах' },
  president:       { name: 'Президент',              desc: 'Победить на выборах' },
  mafia_winner:    { name: 'Дон',                    desc: 'Победить в мафии' },
  daily_done:      { name: 'Дисциплина',             desc: 'Выполнить ежедневный квест' },
  roulette_winner: { name: 'Счастливчик',            desc: 'Выиграть в рулетке в комментариях' },
};

function localDayKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function hasAchievement(userId, code) {
  return !!db.get(`SELECT 1 FROM achievements WHERE user_id = @u AND code = @c`, { u: userId, c: code });
}

export function awardAchievement(userId, code, peerId = 0) {
  if (!userId || userId <= 0) return false;
  if (!ACHIEVEMENTS[code]) return false;
  if (hasAchievement(userId, code)) return false;
  try {
    db.exec(`INSERT OR IGNORE INTO achievements (user_id, code, date_get) VALUES (@u, @c, @d)`,
      { u: userId, c: code, d: nowStr() });
    db.log(peerId || 0, 16, 0, userId, 'получил достижение', ACHIEVEMENTS[code].name);
    if (peerId) {
      api.sendMessage(peerId,
        `${api.mention(userId, 'Пользователь')} получил достижение «${ACHIEVEMENTS[code].name}»! 🏆`
      ).catch(() => {});
    }
    return true;
  } catch (e) {
    console.error('[ACHIEVE]', e.message);
    return false;
  }
}

export function listAchievements(userId) {
  const rows = db.all(`SELECT code, date_get FROM achievements WHERE user_id = @u ORDER BY date_get`, { u: userId });
  return rows.map(r => ({ ...r, ...(ACHIEVEMENTS[r.code] || { name: r.code, desc: '' }) }));
}

const DAILY_QUESTS = [
  { type: 'casino', target: 3, reward: 5000,  text: 'Сыграть 3 раза в казино' },
  { type: 'pay',    target: 1, reward: 3000,  text: 'Сделать 1 перевод другому игроку' },
  { type: 'shop',   target: 1, reward: 4000,  text: 'Купить 1 предмет в магазине' },
  { type: 'slot',   target: 2, reward: 3500,  text: 'Сыграть 2 раза в рулетку' },
];

export function ensureDailyQuest(userId) {
  const today = localDayKey();
  let q = db.get(`SELECT * FROM daily_quests WHERE user_id = @u`, { u: userId });
  if (!q || q.date !== today) {
    const def = DAILY_QUESTS[Math.floor(Math.random() * DAILY_QUESTS.length)];
    db.exec(`INSERT OR REPLACE INTO daily_quests (user_id, date, type, target, progress, reward, claimed) VALUES (@u, @d, @t, @tg, 0, @r, 0)`,
      { u: userId, d: today, t: def.type, tg: def.target, r: def.reward });
    q = db.get(`SELECT * FROM daily_quests WHERE user_id = @u`, { u: userId });
  }
  return q;
}

export function dailyQuestText(q) {
  const def = DAILY_QUESTS.find(d => d.type === q.type);
  return `${def ? def.text : q.type} (${q.progress}/${q.target}), награда: ${formatMoney(q.reward)}`;
}

export function addDailyProgress(userId, type, inc = 1) {
  try {
    const q = ensureDailyQuest(userId);
    if (q.claimed || q.type !== type) return;
    const p = Math.min(q.target, q.progress + inc);
    if (p !== q.progress) {
      db.exec(`UPDATE daily_quests SET progress = @p WHERE user_id = @u`, { p, u: userId });
    }
  } catch (e) {
    console.error('[QUEST]', e.message);
  }
}

export function claimDailyQuest(userId) {
  const q = ensureDailyQuest(userId);
  if (q.claimed) return { ok: false, reason: 'already', quest: q };
  if (q.progress < q.target) return { ok: false, reason: 'not_done', quest: q };
  const acc = db.account(userId);
  db.setAccount(userId, { rubs: acc.rubs + q.reward });
  db.exec(`UPDATE daily_quests SET claimed = 1 WHERE user_id = @u`, { u: userId });
  awardAchievement(userId, 'daily_done');
  return { ok: true, quest: q };
}

// Ежедневные процессы: проценты по вкладам, налоги стран, достижения
export async function tickEconomy() {
  if (cache.get('economy_tick')) return;
  cache.set('economy_tick', 1, 2);
  try {
    const now = new Date();
    const DAY = 86400_000;

    // Проценты по банковским вкладам (2% в день)
    const bankRows = db.all(`SELECT userid, bank, bank_date FROM accounts WHERE bank > 0`);
    for (const row of bankRows) {
      const last = row.bank_date ? new Date(String(row.bank_date).replace(' ', 'T')).getTime() : 0;
      if (!last) {
        db.exec(`UPDATE accounts SET bank_date = @d WHERE userid = @u`, { d: nowStr(), u: row.userid });
        continue;
      }
      const days = Math.floor((now.getTime() - last) / DAY);
      if (days < 1) continue;
      const cappedDays = Math.min(days, 30);
      const interest = Math.floor(row.bank * 0.02 * cappedDays);
      if (interest > 0) {
        db.exec(`UPDATE accounts SET bank = bank + @i, bank_date = @d WHERE userid = @u`,
          { i: interest, d: nowStr(), u: row.userid });
      } else {
        db.exec(`UPDATE accounts SET bank_date = @d WHERE userid = @u`, { d: nowStr(), u: row.userid });
      }
    }

    // Налоги стран (раз в сутки)
    const countries = db.all(`SELECT * FROM countries`);
    for (const c of countries) {
      if (c.date_tax) {
        const lastTax = new Date(String(c.date_tax).replace(' ', 'T')).getTime();
        if (lastTax && now.getTime() - lastTax < DAY) continue;
      }
      const citizens = db.all(`SELECT userid, rubs FROM accounts WHERE country = @c AND rubs > 0`, { c: c.id });
      let collected = 0;
      for (const u of citizens) {
        const tax = Math.floor(u.rubs * (c.tax_income || 0) / 100);
        if (tax <= 0) continue;
        db.exec(`UPDATE accounts SET rubs = rubs - @t WHERE userid = @u`, { t: tax, u: u.userid });
        collected += tax;
      }
      if (collected > 0) {
        db.exec(`UPDATE countries SET rubles = rubles + @s, date_tax = @d WHERE id = @id`,
          { s: collected, d: nowStr(), id: c.id });
      } else {
        db.exec(`UPDATE countries SET date_tax = @d WHERE id = @id`, { d: nowStr(), id: c.id });
      }
    }

    // Достижение «Миллионер»
    const rich = db.all(`SELECT userid FROM accounts WHERE rubs >= 1000000`);
    for (const r of rich) awardAchievement(r.userid, 'millionaire');
  } catch (e) {
    console.error('[ECONOMY]', e.message);
  }
}
