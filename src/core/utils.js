import { db } from '../db/database.js';

// Формат времени для SQLite
export function toSqlDate(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function nowStr() { return toSqlDate(new Date()); }
export function nowUnix() { return Math.floor(Date.now() / 1000); }
export function parseSqlDate(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  return new Date(String(s).replace(' ', 'T'));
}
export function addMinutes(n) { return toSqlDate(new Date(Date.now() + n * 60_000)); }
export function addDays(n) { return toSqlDate(new Date(Date.now() + n * 86400_000)); }
export function addMonths(n) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return toSqlDate(d);
}

// Формат даты "01.01.2024 12:00"
export function formatDate(s) {
  const d = parseSqlDate(s);
  if (!d || isNaN(d.getTime())) return '-';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth()+1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Эмодзи
const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*/gu;
export function emojiCount(text) {
  if (!text) return 0;
  const m = text.match(EMOJI_RE);
  return m ? m.length : 0;
}
export function emojiClear(text) {
  return (text || '').replace(EMOJI_RE, '').replace(/\uFE0F/g, '').replace(/\s+/g, ' ').trim();
}

// Похожесть
export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const len = Math.max(a.length, b.length);
  if (len === 0) return 1;
  let m = 0;
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i++) if (a[i] === b[i]) m++;
  return m / len;
}

// Форматирование денег
export function formatMoney(n) {
  return Number(n).toLocaleString('en-US').replace(/,/g, ' ') + '₽';
}
export function formatEuro(n) {
  return Number(n).toLocaleString('en-US').replace(/,/g, ' ') + '€';
}
export function formatDoll(n) {
  return Number(n).toLocaleString('en-US').replace(/,/g, ' ') + '$';
}

// Разбор суммы ("5к", "1.5kk" и т.п.)
export function parseMoney(str) {
  if (!str) return 0;
  str = String(str).toLowerCase().trim().replace(/\s/g, '').replace(',', '.');
  const suffixMap = {
    'трлн': 1e12, 'триллион': 1e12,
    'млрд': 1e9, 'миллиард': 1e9, 'миллиардов': 1e9, 'миллиарда': 1e9,
    'млн': 1e6, 'million': 1e6, 'millions': 1e6, 'миллион': 1e6, 'миллионов': 1e6, 'кк': 1e6, 'kk': 1e6, 'м': 1e6, 'm': 1e6,
    'тысяч': 1e3, 'тысяча': 1e3, 'тысячи': 1e3, 'тыс': 1e3, 'к': 1e3, 'k': 1e3, 'т': 1e3,
  };
  for (const [suffix, mult] of Object.entries(suffixMap)) {
    if (str.endsWith(suffix)) {
      const num = parseFloat(str.slice(0, -suffix.length));
      return isNaN(num) ? 0 : Math.floor(num * mult);
    }
  }
  const n = parseInt(str);
  return isNaN(n) ? 0 : n;
}

// Биг-числа
export function bigNum(n) {
  try { return BigInt(n); } catch { return 0n; }
}

// Пагинация
export function paginate(arr, page = 1, perPage = 25) {
  const from = (page - 1) * perPage;
  return {
    items: arr.slice(from, from + perPage),
    total: Math.ceil(arr.length / perPage) || 1,
    page
  };
}

// Склонение секунд
export function secondsWord(n) {
  const m = n % 100;
  if (m > 10 && m < 20) return 'секунд';
  const d = n % 10;
  if (d === 1) return 'секунду';
  if (d >= 2 && d <= 4) return 'секунды';
  return 'секунд';
}

// Проверка URL
export function isUrl(text) {
  const re = /(https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
  return re.test(text);
}

// Извлечение домена из URL
export function extractDomain(url) {
  try {
    let s = url.trim();
    if (!s.startsWith('http')) s = 'http://' + s;
    return new URL(s).hostname.replace('www.', '');
  } catch { return null; }
}