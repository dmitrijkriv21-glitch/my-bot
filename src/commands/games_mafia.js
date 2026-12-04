import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { cache } from '../core/cache.js';

export const mafiaGames = new Map();

export class MafiaGame {
  constructor(peerId, creatorId) {
    this.peerId = peerId;
    this.creatorId = creatorId;
    this.status = 'start';
    this.players = new Map();
    this.startAt = Date.now() + 120_000;
    this.deadline = this.startAt;
  }

  addPlayer(userId) {
    if (this.players.has(userId)) return false;
    if (this.players.size >= 25) return false;
    this.players.set(userId, { role: 'not' });
    return true;
  }

  async start() {
    if (this.players.size < 3) {
      await api.sendMessage(this.peerId, 'Количество участников в мафию должно быть более трёх человек. Игра остановлена.');
      mafiaGames.delete(this.peerId);
      return;
    }

    const ids = [...this.players.keys()];
    const shuffle = arr => arr.sort(() => Math.random() - 0.5);
    shuffle(ids);

    const done = ids.shift();
    const komissar = ids.shift();
    let doctor = 0;
    const mafios = [];

    if (this.players.size >= 5) doctor = ids.shift();
    if (this.players.size >= 7) mafios.push(ids.shift());
    if (this.players.size >= 13) mafios.push(ids.shift());
    if (this.players.size >= 20) mafios.push(ids.shift());

    this.players.get(done).role = 'done';
    this.players.get(komissar).role = 'komissar';
    if (doctor) this.players.get(doctor).role = 'doctor';
    for (const m of mafios) this.players.get(m).role = 'mafia';
    for (const id of ids) this.players.get(id).role = 'people';

    this.status = 'night';
    this.deadline = Date.now() + 60_000;

    const alive = await getAlivePlayersList(this);
    const names = await api.getNames([...this.players.keys()]);

    await api.sendMessage(this.peerId,
      `Игра в мафию началась.<br>Игроков: ${this.players.size}<br><br>В живых:<br><br>${await getAliveText(this, names)}`
    );

    for (const id of ids) {
      await api.sendMessage(id, 'Вы обычный мирный житель. Цель — остаться в живых.').catch(()=>{});
    }
    for (const m of mafios) {
      await api.sendMessage(m, 'Вы член преступной группировки.<br><br>Началась ночь. Выберите, кого убить. Решает Дон.').catch(()=>{});
    }

    const aliveIds = alive;
    const namesArr = await api.getNames(aliveIds);
    const buttons = aliveIds.map(id => ({ label: namesArr[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_don id${id}`, color: 'secondary' }));

    await api.sendMessage(done, 'Вы — Дон мафии. Выберите жертву.', { keyboard: api.keyboard([buttons]) }).catch(()=>{});

    const komissarButtons = aliveIds.map(id => ({ label: namesArr[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_com id${id}`, color: 'secondary' }));
    await api.sendMessage(komissar, 'Вы — комиссар. Выберите, кого проверить или ликвидировать.', { keyboard: api.keyboard([komissarButtons]) }).catch(()=>{});

    if (doctor) {
      const docButtons = aliveIds.map(id => ({ label: namesArr[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_doc id${id}`, color: 'secondary' }));
      await api.sendMessage(doctor, 'Вы — доктор. Выберите, кого защитить.', { keyboard: api.keyboard([docButtons]) }).catch(()=>{});
    }

    cache.delete(`mafia_don_${this.peerId}`);
    cache.delete(`mafia_com_${this.peerId}`);
    cache.delete(`mafia_doc_${this.peerId}`);
  }

  async night() {
    const donChoice = cache.get(`mafia_don_${this.peerId}`);
    const comChoice = cache.get(`mafia_com_${this.peerId}`);
    const docChoice = cache.get(`mafia_doc_${this.peerId}`);
    const comAction = cache.get(`mafia_com_action_${this.peerId}`) || 'kill';

    const died = [];
    if (donChoice && donChoice !== docChoice) died.push(donChoice);
    if (comAction === 'kill' && comChoice && comChoice !== docChoice && comChoice !== donChoice) died.push(comChoice);

    for (const id of died) {
      const p = this.players.get(id);
      if (p) { p.lastRole = p.role; p.role = 'dead'; }
    }

    const names = await api.getNames([...this.players.keys()]);
    let text = 'Наступает утро.<br><br>';
    if (died.length) {
      text += 'Не выжили:<br>';
      for (const id of died) text += `— ${api.mention(id, names[id] || 'Пользователь')}<br>`;
    } else text += 'Никто не погиб.<br>';

    const aliveIds = await getAlivePlayersList(this);
    text += `<br>В живых:<br>${await getAliveText(this, names)}`;

    this.status = 'day';
    this.deadline = Date.now() + 60_000;
    cache.delete(`mafia_don_${this.peerId}`);
    cache.delete(`mafia_com_${this.peerId}`);
    cache.delete(`mafia_doc_${this.peerId}`);

    await api.sendMessage(this.peerId, text);
    if (await checkWin(this)) return;

    await api.sendMessage(this.peerId, 'Время линчевать кого-то на дневном суде.');
    const buttons = aliveIds.map(id => ({ label: names[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_peo id${id}`, color: 'secondary' }));
    for (const id of aliveIds) {
      await api.sendMessage(id, 'Выберите, за кого хотите проголосовать на дневном суде.', { keyboard: api.keyboard([buttons]) }).catch(()=>{});
    }
  }

  async day() {
    const votes = cache.get(`mafia_votes_${this.peerId}`) || {};
    const counts = {};
    for (const [voter, target] of Object.entries(votes)) counts[target] = (counts[target] || 0) + 1;

    let maxId = 0, maxVotes = 0, tie = false;
    for (const [id, c] of Object.entries(counts)) {
      if (c > maxVotes) { maxVotes = c; maxId = parseInt(id); tie = false; }
      else if (c === maxVotes) tie = true;
    }

    const names = await api.getNames([...this.players.keys()]);

    if (tie || maxId === 0) {
      await api.sendMessage(this.peerId, 'Голоса разошлись. Никто не казнён.');
    } else {
      const p = this.players.get(maxId);
      if (p) { p.lastRole = p.role; p.role = 'dead'; }
      await api.sendMessage(this.peerId, `${api.mention(maxId, names[maxId] || 'Пользователь')} казнён по решению суда.`);
    }

    if (await checkWin(this)) return;

    this.status = 'night';
    this.deadline = Date.now() + 60_000;
    cache.delete(`mafia_votes_${this.peerId}`);

    const aliveIds = await getAlivePlayersList(this);
    const buttons = aliveIds.map(id => ({ label: names[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_don id${id}`, color: 'secondary' }));

    let doneId = 0, comId = 0, docId = 0;
    for (const [id, p] of this.players) {
      const r = p.role === 'dead' ? p.lastRole : p.role;
      if (r === 'done') doneId = id;
      if (r === 'komissar') comId = id;
      if (r === 'doctor') docId = id;
    }

    await api.sendMessage(this.peerId, `Наступает ночь.<br><br>В живых:<br>${await getAliveText(this, names)}`);

    if (doneId && this.players.get(doneId).role !== 'dead') {
      await api.sendMessage(doneId, 'Началась ночь. Выберите жертву.', { keyboard: api.keyboard([buttons]) }).catch(()=>{});
    }
    if (comId && this.players.get(comId).role !== 'dead') {
      const comButtons = aliveIds.map(id => ({ label: names[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_com id${id}`, color: 'secondary' }));
      await api.sendMessage(comId, 'Выберите, кого проверить.', { keyboard: api.keyboard([comButtons]) }).catch(()=>{});
    }
    if (docId && this.players.get(docId).role !== 'dead') {
      const docButtons = aliveIds.map(id => ({ label: names[id]?.split(' ')[0]?.substring(0, 12) || 'Игрок', command: `mafia_doc id${id}`, color: 'secondary' }));
      await api.sendMessage(docId, 'Выберите, кого защитить.', { keyboard: api.keyboard([docButtons]) }).catch(()=>{});
    }
  }
}

async function getAlivePlayersList(game) {
  const alive = [];
  for (const [id, p] of game.players) if (p.role !== 'dead') alive.push(id);
  return alive;
}

async function getAliveText(game, names) {
  const alive = await getAlivePlayersList(game);
  let text = '';
  for (const id of alive) text += `— ${api.mention(id, names[id] || 'Пользователь')}<br>`;
  return text;
}

async function checkWin(game) {
  const alive = await getAlivePlayersList(game);
  let mafia = 0, komissar = 0, done = 0, people = 0, doctor = 0;
  for (const id of alive) {
    const r = game.players.get(id).role;
    if (r === 'mafia') mafia++;
    else if (r === 'done') done++;
    else if (r === 'komissar') komissar++;
    else if (r === 'doctor') doctor++;
    else people++;
  }

  let winner = null;
  if ((done + mafia) === 0) winner = 'peoples';
  else if ((komissar + people + doctor) === 0) winner = 'mafia';
  else if (alive.length <= 2) winner = done > 0 ? 'mafia' : 'peoples';

  if (!winner) return false;

  const names = await api.getNames(alive);
  const winners = alive.filter(id => {
    const r = game.players.get(id).role;
    if (winner === 'mafia') return r === 'done' || r === 'mafia';
    return r === 'komissar' || r === 'people' || r === 'doctor';
  });

  let text = `Игра завершена. Победили — ${winner === 'mafia' ? 'мафиози' : 'мирные жители'}.<br>Они получают по 20 тысяч рублей!<br><br>Победители:<br>`;
  for (const id of winners) {
    const r = game.players.get(id).role;
    text += `— ${api.mention(id, names[id] || 'Пользователь')} (${r})<br>`;
  }

  await api.sendMessage(game.peerId, text);
  for (const id of winners) {
    const a = db.account(id);
    db.setAccount(id, { rubs: a.rubs + 20000 });
  }

  mafiaGames.delete(game.peerId);
  return true;
}

// ================ КОМАНДЫ ================
const cmds = {
  async мафия(ctx) {
    if (mafiaGames.has(ctx.msg.PeerId)) return ctx.reply('🔪 Игра в мафию уже запущена');
    const game = new MafiaGame(ctx.msg.PeerId, ctx.msg.FromId);
    mafiaGames.set(ctx.msg.PeerId, game);

    const names = await api.getNames([ctx.msg.FromId]);
    const kb = api.keyboard([[
      { label: 'Присоединиться', command: 'invitemaf', color: 'secondary' },
      { label: 'Начать игру', command: 'startmafia', color: 'negative' },
      { label: 'Добавить время', command: 'addmafia', color: 'secondary' }
    ]]);
    await ctx.reply(`🔪 ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователь')} предложил начать игру в мафию.<br><br>👥 Игроков: 0<br>⌛Начало через: 2 минуты.`, { keyboard: kb });
    return true;
  },

  async invitemaf(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'start') return ctx.reply('🔪 Игра в мафию не запущена, либо уже началась.');

    const a = db.account(ctx.msg.FromId);
    if (a.accept_ls !== 1) {
      return ctx.reply(`${api.mention(ctx.msg.FromId, 'Пользователь')}, я не могу писать вам личные сообщения.<br>🌐 Перейдите ко мне на страницу, напишите мне в личные сообщения и попробуйте ещё раз.`);
    }

    const myMafia = cache.get(`mafiauser_${ctx.msg.FromId}`);
    if (myMafia) return ctx.reply('Вы уже принимаете участие в другой игре.');

    if (game.players.size >= 25) return ctx.reply('К сожалению, играть в мафию можно максимум 25 людям.');
    if (game.players.has(ctx.msg.FromId)) return ctx.reply('Вы уже являетесь участником игры.');

    await api.sendMessage(ctx.msg.FromId, '🔪 Вы присоединились к игре мафия.').catch(()=>{});
    game.addPlayer(ctx.msg.FromId);
    cache.set(`mafiauser_${ctx.msg.FromId}`, ctx.msg.PeerId, 20);

    const timeLeft = Math.max(0, Math.floor((game.startAt - Date.now()) / 1000));
    const timeText = `${timeLeft} ${secondsWord(timeLeft)}`;
    const kb = api.keyboard([[
      { label: 'Присоединиться', command: 'invitemaf', color: 'secondary' },
      { label: 'Начать игру', command: 'startmafia', color: 'negative' },
      { label: 'Добавить время', command: 'addmafia', color: 'secondary' }
    ]]);
    await ctx.reply(`🚀 ${api.mention(ctx.msg.FromId, 'Пользователь')} присоединился к игре в мафию.<br><br>👥 Игроков: ${game.players.size}<br>⌛Начало через: ${timeText}.`, { keyboard: kb });
    return true;
  },

  async startmafia(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game) return ctx.reply('🔪 Игра в мафию не запущена, либо уже началась.');
    if (game.status !== 'start') return ctx.reply('🔪 Игра в мафию не запущена, либо уже началась.');
    game.startAt = Date.now() - 1000;
    game.deadline = Date.now() - 1000;
    return true;
  },

  async addmafia(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'start') return ctx.reply('🔪 Игра в мафию не запущена, либо уже началась.');
    if (!game.players.has(ctx.msg.FromId)) return ctx.reply('Вы не играете в мафию.');
    game.startAt += 60_000;
    const timeLeft = Math.max(0, Math.floor((game.startAt - Date.now()) / 1000));
    await ctx.reply(`🚀 ${api.mention(ctx.msg.FromId, 'Пользователь')} продлил время ожидания на одну минуту.<br>⌛Начало через: ${timeLeft} ${secondsWord(timeLeft)}.`);
    return true;
  },

  async mafia_don(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'night') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    if (!target) return false;
    cache.set(`mafia_don_${ctx.msg.PeerId}`, target, 5);
    await ctx.reply('🔪 Выбор сделан.');
    return true;
  },

  async mafia_com(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'night') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    if (!target) return false;
    cache.set(`mafia_com_${ctx.msg.PeerId}`, target, 5);
    const kb = api.keyboard([[
      { label: 'Проверить', command: `mafia_check id${target}`, color: 'positive' },
      { label: 'Ликвидировать', command: `maf_kilkom id${target}`, color: 'negative' }
    ]]);
    await ctx.reply('☠ Вы можете либо проверить человека (узнать его роль), либо ликвидировать.', { keyboard: kb });
    return true;
  },

  async mafia_check(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'night') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    const p = game.players.get(target);
    if (!p) return false;
    const names = await api.getNames([target]);
    const roles = { people: 'мирный житель', done: 'дон мафии', mafia: 'мафиози', komissar: 'комиссар', doctor: 'доктор', dead: 'мёртв' };
    await ctx.reply(`${api.mention(target, names[target] || 'Пользователь')} — ${roles[p.role] || 'неизвестно'}`);
    return true;
  },

  async maf_kilkom(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'night') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    cache.set(`mafia_com_${ctx.msg.PeerId}`, target, 5);
    cache.set(`mafia_com_action_${ctx.msg.PeerId}`, 'kill', 5);
    const names = await api.getNames([target]);
    await ctx.reply(`${api.mention(target, names[target] || 'Пользователь')} будет ликвидирован.`);
    return true;
  },

  async mafia_doc(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'night') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    cache.set(`mafia_doc_${ctx.msg.PeerId}`, target, 5);
    await ctx.reply('💊 Выбор сделан.');
    return true;
  },

  async mafia_peo(ctx) {
    const game = mafiaGames.get(ctx.msg.PeerId);
    if (!game || game.status !== 'day') return false;
    const target = parseInt((ctx.args[0] || '').replace('id', ''));
    const votes = cache.get(`mafia_votes_${ctx.msg.PeerId}`) || {};
    votes[ctx.msg.FromId] = target;
    cache.set(`mafia_votes_${ctx.msg.PeerId}`, votes, 5);
    const names = await api.getNames([ctx.msg.FromId]);
    await ctx.reply(`📝 ${api.mention(ctx.msg.FromId, names[ctx.msg.FromId] || 'Пользователь')} проголосовал(а).`);
    return true;
  }
};

function secondsWord(n) {
  const m = n % 100;
  if (m > 10 && m < 20) return 'секунд';
  const d = n % 10;
  if (d === 1) return 'секунду';
  if (d >= 2 && d <= 4) return 'секунды';
  return 'секунд';
}

export async function handle(ctx) {
  if (cmds[ctx.command]) return cmds[ctx.command](ctx);
  return false;
}

export async function tickMafia() {
  for (const [peerId, game] of mafiaGames) {
    if (Date.now() < game.deadline) continue;
    try {
      if (game.status === 'start') await game.start();
      else if (game.status === 'night') await game.night();
      else if (game.status === 'day') await game.day();
    } catch (e) {
      console.error('[MAFIA]', e);
    }
  }
}