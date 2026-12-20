import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function localSqlNow(date = new Date()) {
  const d = date;
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

class DB {
  constructor() {
    this.db = new Database(config.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.migrate();
  }

  migrate() {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    this.db.exec(schema);
    // Безопасные миграции для уже существующих БД
    const addColumn = (table, column, def) => {
      try {
        const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
        if (cols.length && !cols.find(c => c.name === column)) {
          this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
          console.log(`[DB] Миграция: добавлено поле ${table}.${column}`);
        }
      } catch (e) {
        console.warn(`[DB] Миграция ${table}.${column}:`, e.message);
      }
    };
    addColumn('accounts', 'chanse_kazino', 'INTEGER NOT NULL DEFAULT 5');
    addColumn('accounts', 'bank', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('accounts', 'bank_date', 'TEXT');
    addColumn('peers', 'log_peer', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('peers', 'captcha', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('warns', 'date_expire', 'TEXT');
    addColumn('reports', 'category', "TEXT NOT NULL DEFAULT 'Общее'");
    console.log('[DB] Схема загружена');
  }

  exec(sql, params = {}) { return this.db.prepare(sql).run(params); }
  get(sql, params = {})  { return this.db.prepare(sql).get(params); }
  all(sql, params = {})  { return this.db.prepare(sql).all(params); }

  // ===== Peer =====
  peerReg(peerId) {
    this.exec(`INSERT OR IGNORE INTO peers (peer_id) VALUES (@p)`, { p: peerId });
  }
  peer(peerId) {
    this.peerReg(peerId);
    return this.get(`SELECT * FROM peers WHERE peer_id = @p`, { p: peerId });
  }
  setPeer(peerId, fields) {
    this.peerReg(peerId);
    const keys = Object.keys(fields);
    const set = keys.map(k => `${k} = @${k}`).join(', ');
    this.exec(`UPDATE peers SET ${set} WHERE peer_id = @peer_id`, { ...fields, peer_id: peerId });
  }
  peerIsVip(peerId) {
    const p = this.peer(peerId);
    if (!p.vip) return false;
    if (new Date(p.vip) < new Date()) {
      this.setPeer(peerId, { vip: null });
      return false;
    }
    return true;
  }

  // ===== Member =====
  memberReg(peerId, userId) {
    this.exec(`INSERT OR IGNORE INTO peer_members (peer_id, user_id) VALUES (@p, @u)`, { p: peerId, u: userId });
  }
  member(peerId, userId) {
    this.memberReg(peerId, userId);
    const m = this.get(`SELECT * FROM peer_members WHERE peer_id = @p AND user_id = @u`, { p: peerId, u: userId });
    if (m?.mute && new Date(m.mute) <= new Date()) {
      this.exec(`UPDATE peer_members SET mute = NULL WHERE peer_id = @p AND user_id = @u`, { p: peerId, u: userId });
      m.mute = null;
    }
    return m;
  }
  setMember(peerId, userId, fields) {
    this.memberReg(peerId, userId);
    const keys = Object.keys(fields);
    const set = keys.map(k => `${k} = @${k}`).join(', ');
    this.exec(`UPDATE peer_members SET ${set} WHERE peer_id = @p AND user_id = @u`, { ...fields, p: peerId, u: userId });
  }
  setPriority(peerId, userId, pr) { this.setMember(peerId, userId, { priority: pr }); }
  setNick(peerId, userId, nick) { this.setMember(peerId, userId, { nick: nick || null }); }
  setMute(peerId, userId, until) { this.setMember(peerId, userId, { mute: until }); }
  setWarns(peerId, userId, n) { this.setMember(peerId, userId, { warns: n }); }
  setGamemode(peerId, userId, mode, by) { this.setMember(peerId, userId, { gamemode: mode, gamemode_by: by }); }
  setNoMention(peerId, userId, v) { this.setMember(peerId, userId, { no_mention: v ? 1 : 0 }); }
  setLeavePeer(peerId, userId, v) { this.setMember(peerId, userId, { leave_peer: v ? 1 : 0 }); }

  allRolesMembers(peerId, limit = 200) {
    return this.all(`SELECT user_id FROM peer_members WHERE peer_id = @p AND priority > 0 ORDER BY priority DESC LIMIT @l`, { p: peerId, l: limit });
  }
  nicksList(peerId) {
    return this.all(`SELECT user_id, nick FROM peer_members WHERE peer_id = @p AND nick IS NOT NULL AND nick != ''`, { p: peerId });
  }
  allMembers(peerId) {
    return this.all(`SELECT * FROM peer_members WHERE peer_id = @p`, { p: peerId });
  }
  gamemodesList(peerId) {
    return this.all(`SELECT * FROM peer_members WHERE peer_id = @p AND gamemode != 0`, { p: peerId });
  }

  // ===== Roles =====
  roleName(peerId, priority) {
    const r = this.get(`SELECT name FROM role_names WHERE peer_id = @p AND priority = @pr`, { p: peerId, pr: priority });
    if (r) return r.name;
    if (priority >= 100) return 'Владелец';
    if (priority >= 80) return 'Главный Администратор';
    if (priority >= 60) return 'Администратор';
    if (priority >= 40) return 'Модератор';
    if (priority >= 20) return 'Помощник';
    return 'Пользователь';
  }
  setRoleName(peerId, priority, name, admin = 0) {
    this.exec(`INSERT OR REPLACE INTO role_names (peer_id, priority, name, admin) VALUES (@p, @pr, @n, @a)`,
      { p: peerId, pr: priority, n: name, a: admin });
  }
  deleteRole(peerId, priority) {
    this.exec(`DELETE FROM role_names WHERE peer_id = @p AND priority = @pr`, { p: peerId, pr: priority });
  }
  allRoles(peerId) {
    return this.all(`SELECT * FROM role_names WHERE peer_id = @p ORDER BY priority`, { p: peerId });
  }

  // ===== Warns =====
  addWarn(peerId, userId, adminId, reason, days = 30) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    this.exec(`INSERT INTO warns (peer_id, user_id, admin_id, reason, date_add, date_expire) VALUES (@p, @u, @a, @r, @d, @e)`,
      { p: peerId, u: userId, a: adminId, r: reason, d: localSqlNow(), e: localSqlNow(d) });
  }
  cleanExpiredWarns(peerId, userId) {
    const now = localSqlNow();
    const changed = this.exec(
      `UPDATE warns SET deleted = 1 WHERE peer_id = @p AND user_id = @u AND deleted = 0 AND date_expire IS NOT NULL AND date_expire <= @now`,
      { p: peerId, u: userId, now }
    );
    if (changed.changes > 0) {
      const cnt = this.get(
        `SELECT COUNT(*) as c FROM warns WHERE peer_id = @p AND user_id = @u AND deleted = 0 AND (date_expire IS NULL OR date_expire > @now)`,
        { p: peerId, u: userId, now }
      )?.c || 0;
      this.setWarns(peerId, userId, cnt);
    }
  }
  activeWarns(peerId, userId) {
    this.cleanExpiredWarns(peerId, userId);
    return this.all(`SELECT * FROM warns WHERE peer_id = @p AND user_id = @u AND deleted = 0 AND (date_expire IS NULL OR date_expire > @now) ORDER BY id DESC`,
      { p: peerId, u: userId, now: localSqlNow() });
  }
  warnHistory(peerId, userId, limit = 20) {
    return this.all(`SELECT * FROM warns WHERE peer_id = @p AND user_id = @u ORDER BY id DESC LIMIT @l`,
      { p: peerId, u: userId, l: limit });
  }
  deleteWarn(id) {
    this.exec(`UPDATE warns SET deleted = 1 WHERE id = @id`, { id });
  }
  clearWarns(peerId, userId) {
    this.exec(`UPDATE warns SET deleted = 1 WHERE peer_id = @p AND user_id = @u AND deleted = 0`, { p: peerId, u: userId });
    this.setWarns(peerId, userId, 0);
  }

  // ===== Bans =====
  addBan(peerId, userId, adminId, reason, until) {
    this.exec(`INSERT INTO bans (peer_id, user_id, admin_id, reason, date_unban) VALUES (@p, @u, @a, @r, @d)`,
      { p: peerId, u: userId, a: adminId, r: reason, d: until });
  }
  getBan(peerId, userId) {
    const ban = this.get(`SELECT * FROM bans WHERE peer_id = @p AND user_id = @u ORDER BY id DESC LIMIT 1`,
      { p: peerId, u: userId });
    if (!ban) return null;
    if (ban.date_unban && ban.date_unban < localSqlNow()) {
      this.removeBan(peerId, userId);
      return null;
    }
    return ban;
  }
  removeBan(peerId, userId) {
    this.exec(`DELETE FROM bans WHERE peer_id = @p AND user_id = @u`, { p: peerId, u: userId });
  }
  banList(peerId) {
    this.exec(`DELETE FROM bans WHERE peer_id = @p AND date_unban IS NOT NULL AND date_unban < @now`,
      { p: peerId, now: localSqlNow() });
    return this.all(`SELECT * FROM bans WHERE peer_id = @p ORDER BY id DESC`, { p: peerId });
  }

  // ===== Logs =====
  log(peerId, type, userId, target, text, d1 = '', d2 = '') {
    this.exec(`INSERT INTO logs (peer_id, user_id, target_id, type, text, data1, data2, date_log) 
      VALUES (@p, @u, @t, @ty, @tx, @d1, @d2, @dl)`,
      { p: peerId, u: userId, t: target, ty: type, tx: text, d1, d2, dl: localSqlNow() });
  }
  userLogs(peerId, userId, limit = 25) {
    return this.all(`SELECT * FROM logs WHERE peer_id = @p AND (user_id = @u OR target_id = @u) ORDER BY id DESC LIMIT @l`,
      { p: peerId, u: userId, l: limit });
  }
  peerLogs(peerId, limit = 100) {
    return this.all(`SELECT * FROM logs WHERE peer_id = @p ORDER BY id DESC LIMIT @l`, { p: peerId, l: limit });
  }

  // ===== Accounts =====
  accountReg(userId) {
    this.exec(`INSERT OR IGNORE INTO accounts (userid) VALUES (@u)`, { u: userId });
  }
  account(userId) {
    this.accountReg(userId);
    return this.get(`SELECT * FROM accounts WHERE userid = @u`, { u: userId });
  }
  setAccount(userId, fields) {
    this.accountReg(userId);
    const keys = Object.keys(fields);
    const set = keys.map(k => `${k} = @${k}`).join(', ');
    this.exec(`UPDATE accounts SET ${set} WHERE userid = @u`, { ...fields, u: userId });
  }
  userIsVip(userId) {
    const a = this.account(userId);
    if (a.vip_type == 0) return false;
    if (!a.vip) return true;
    if (new Date(a.vip) < new Date()) {
      this.setAccount(userId, { vip_type: 0, vip: null });
      return false;
    }
    return true;
  }
  topRubs(limit = 30) {
    return this.all(`SELECT userid, rubs FROM accounts ORDER BY rubs DESC LIMIT @l`, { l: limit });
  }
  topRating(limit = 20) {
    return this.all(`SELECT userid, rating FROM accounts ORDER BY rating DESC LIMIT @l`, { l: limit });
  }

  // ===== Bot Bans =====
  botBan(userId) {
    const ban = this.get(`SELECT * FROM bot_bans WHERE user_id = @u`, { u: userId });
    if (!ban) return undefined;
    if (ban.date_unban && ban.date_unban < localSqlNow()) {
      this.removeBotBan(userId);
      return undefined;
    }
    return ban;
  }
  addBotBan(userId, type, adminId, reason, until, comment = '') {
    this.exec(`INSERT OR REPLACE INTO bot_bans (user_id, type_ban, banned_by, reason, date_unban, comment) 
      VALUES (@u, @t, @a, @r, @d, @c)`,
      { u: userId, t: type, a: adminId, r: reason, d: until, c: comment });
  }
  removeBotBan(userId) {
    this.exec(`DELETE FROM bot_bans WHERE user_id = @u`, { u: userId });
  }

  // ===== Pools =====
  pool(id) {
    return this.get(`SELECT * FROM pools WHERE id = @id`, { id });
  }
  poolList(ownerId) {
    return this.all(`SELECT * FROM pools WHERE owner_id = @o`, { o: ownerId });
  }
  poolCreate(ownerId) {
    this.exec(`INSERT INTO pools (owner_id) VALUES (@o)`, { o: ownerId });
    return this.db.prepare(`SELECT last_insert_rowid() as id`).get().id;
  }
  poolDelete(id) {
    this.exec(`DELETE FROM pools WHERE id = @id`, { id });
    this.exec(`UPDATE peers SET in_pool = 0 WHERE in_pool = @id`, { id });
  }
  poolPeers(id) {
    return this.all(`SELECT peer_id FROM peers WHERE in_pool = @id`, { id });
  }

  // ===== Reports =====
  reportByFrom(fromId, peerId) {
    return this.get(`SELECT * FROM reports WHERE from_id = @f AND peer_id = @p AND closed = 0 ORDER BY id DESC LIMIT 1`,
      { f: fromId, p: peerId });
  }
  reportById(id) {
    return this.get(`SELECT * FROM reports WHERE id = @id`, { id });
  }
  reportCreate(fromId, peerId, category = 'Общее') {
    this.exec(`INSERT INTO reports (from_id, peer_id, category, last_activity) VALUES (@f, @p, @c, @d)`,
      { f: fromId, p: peerId, c: category, d: localSqlNow() });
    return this.db.prepare(`SELECT last_insert_rowid() as id`).get().id;
  }
  reportMessages(id, limit = 10) {
    return this.all(`SELECT * FROM report_messages WHERE report_id = @id ORDER BY id DESC LIMIT @l`, { id, l: limit });
  }
  reportAddMessage(id, fromId, text, worker = false, attach = 0) {
    this.exec(`INSERT INTO report_messages (report_id, from_id, message, is_worker, attachments, date_created) 
      VALUES (@id, @f, @m, @w, @a, @d)`, { id, f: fromId, m: text, w: worker ? 1 : 0, a: attach, d: localSqlNow() });
    return this.db.prepare(`SELECT last_insert_rowid() as id`).get().id;
  }
  reportAttachmentAdd(peerId, reportId, reportMessageId, fromId, info) {
    this.exec(
      `INSERT INTO report_attachments (peer_id, report_id, report_message_id, from_id, type, access_key, photo_id, photo_album_id, photo_owner_id, photo_user_id, photo_text)
       VALUES (@p, @r, @m, @f, @t, @ak, @pid, @alb, @own, @usr, @txt)`,
      {
        p: peerId, r: reportId, m: reportMessageId, f: fromId,
        t: info.type || 'photo', ak: info.access_key || null,
        pid: info.photo_id || null, alb: info.photo_album_id || null,
        own: info.photo_owner_id || null, usr: info.photo_user_id || null,
        txt: info.photo_text || null
      }
    );
  }
  reportAttachments(reportId) {
    return this.all(`SELECT * FROM report_attachments WHERE report_id = @id ORDER BY id`, { id: reportId });
  }
  reportSetClose(id, closed) {
    this.exec(`UPDATE reports SET closed = @c WHERE id = @id`, { id, c: closed });
  }
  reportSetWorker(id, worker) {
    this.exec(`UPDATE reports SET worker = @w WHERE id = @id`, { id, w: worker });
  }
  reportSetMark(id, mark) {
    this.exec(`UPDATE reports SET mark = @m WHERE id = @id`, { id, m: mark });
  }
  reportsOpen(limit = 15) {
    return this.all(`SELECT * FROM reports WHERE closed = 0 ORDER BY last_activity ASC LIMIT @l`, { l: limit });
  }

  // ===== Admins / Sys Staff =====
  admin(userId) {
    return this.get(`SELECT * FROM admins WHERE user_id = @u`, { u: userId });
  }
  adminReg(userId, addedBy = 0, staffRole = 'agent') {
    this.exec(
      `INSERT OR IGNORE INTO admins (user_id, staff_role, added_by) VALUES (@u, @r, @a)`,
      { u: userId, r: staffRole, a: addedBy }
    );
  }
  adminRemove(userId) {
    this.exec(`DELETE FROM admins WHERE user_id = @u`, { u: userId });
  }
  adminSetField(userId, field, val) {
    this.exec(`UPDATE admins SET ${field} = @v WHERE user_id = @u`, { u: userId, v: val });
  }
  adminSetStaffRole(userId, role) {
    this.exec(`UPDATE admins SET staff_role = @r WHERE user_id = @u`, { u: userId, r: role });
  }
  adminSetExpire(userId, date) {
    this.exec(`UPDATE admins SET expire = @d WHERE user_id = @u`, { u: userId, d: date });
  }
  adminAddAnswer(userId) {
    this.exec(`UPDATE admins SET answers = answers + 1 WHERE user_id = @u`, { u: userId });
  }
  adminAddMark(userId, mark) {
    this.exec(`UPDATE admins SET marks = marks + @m WHERE user_id = @u`, { u: userId, m: mark });
  }
  adminsAll() {
    return this.all(`SELECT * FROM admins`);
  }
  agentQuests(userId) {
    const r = this.get(`SELECT COUNT(*) as c FROM peers WHERE sys_mention_worker = @u`, { u: userId });
    return r?.c || 0;
  }

  // ===== Questions =====
  questionCreate(userId, fromId, text) {
    this.exec(`INSERT INTO questions (user_id, from_id, question, date_add) VALUES (@u, @f, @t, @d)`,
      { u: userId, f: fromId, t: text, d: localSqlNow() });
    return this.db.prepare(`SELECT last_insert_rowid() as id`).get().id;
  }
  question(id) {
    return this.get(`SELECT * FROM questions WHERE id = @id`, { id });
  }
  questionSetAnswer(id, text) {
    this.exec(`UPDATE questions SET answer = @a WHERE id = @id`, { id, a: text });
  }
  questionList(userId) {
    return this.all(`SELECT * FROM questions WHERE user_id = @u OR from_id = @u ORDER BY id DESC LIMIT 20`, { u: userId });
  }

  // ===== Slaves =====
  slaveReg(userId) {
    this.exec(`INSERT OR IGNORE INTO slaves (user_id) VALUES (@u)`, { u: userId });
  }
  slave(userId) {
    this.slaveReg(userId);
    return this.get(`SELECT * FROM slaves WHERE user_id = @u`, { u: userId });
  }
  setSlave(userId, fields) {
    this.slaveReg(userId);
    const keys = Object.keys(fields);
    const set = keys.map(k => `${k} = @${k}`).join(', ');
    this.exec(`UPDATE slaves SET ${set} WHERE user_id = @u`, { ...fields, u: userId });
  }
  slavesOf(ownerId) {
    return this.all(`SELECT * FROM slaves WHERE owner = @o ORDER BY job_pay DESC`, { o: ownerId });
  }

  // ===== Marriages =====
  marriagesAll(peerId) {
    return this.all(`SELECT * FROM marriages WHERE peer_id = @p`, { p: peerId });
  }
  marriageUser(peerId, userId) {
    return this.get(`SELECT * FROM marriages WHERE peer_id = @p AND (husband = @u OR wife = @u)`,
      { p: peerId, u: userId });
  }
  marriageAdd(peerId, husband, wife) {
    this.exec(`INSERT INTO marriages (peer_id, husband, wife) VALUES (@p, @h, @w)`, { p: peerId, h: husband, w: wife });
  }
  marriageDelete(peerId, husband, wife) {
    this.exec(`DELETE FROM marriages WHERE peer_id = @p AND husband = @h AND wife = @w`,
      { p: peerId, h: husband, w: wife });
  }

  // ===== Custom cmds =====
  customCmds(peerId) {
    const rows = this.all(`SELECT * FROM custom_cmds WHERE peer_id = @p`, { p: peerId });
    const map = {};
    for (const r of rows) map[r.command] = r;
    return map;
  }
  customCmdAdd(peerId, command, args, target, type) {
    this.exec(`INSERT OR REPLACE INTO custom_cmds (peer_id, command, args, target_cmd, type_cmd) 
      VALUES (@p, @c, @a, @t, @ty)`,
      { p: peerId, c: command, a: args, t: target, ty: type });
  }

  // ===== Rules cmds =====
  cmdRule(peerId, command) {
    return this.get(`SELECT * FROM rules_cmds WHERE peer_id = @p AND command = @c`, { p: peerId, c: command });
  }
  cmdRuleSet(peerId, command, priority, admin) {
    this.exec(`INSERT OR REPLACE INTO rules_cmds (peer_id, command, priority, admin) VALUES (@p, @c, @pr, @a)`,
      { p: peerId, c: command, pr: priority, a: admin });
  }

  // ===== Stats =====
  statsGet(peerId, dateCreate, userId = -1) {
    return this.get(`SELECT * FROM stats WHERE peer_id = @p AND date_create = @d AND user_id = @u`,
      { p: peerId, d: dateCreate, u: userId });
  }
  statsInc(peerId, dateCreate, userId, field, val = 1) {
    this.exec(`INSERT INTO stats (peer_id, date_create, user_id, ${field}) VALUES (@p, @d, @u, @v)
      ON CONFLICT(peer_id, date_create, user_id) DO UPDATE SET ${field} = ${field} + @v`,
      { p: peerId, d: dateCreate, u: userId, v: val });
  }
  statsToday(dateCreate) {
    return this.all(`SELECT * FROM stats WHERE date_create = @d AND user_id = -1 ORDER BY peer_id`,
      { d: dateCreate });
  }

  // ===== Deleted messages =====
  deletedMsgSave(peerId, msgId, fromId, text) {
    this.exec(`INSERT OR REPLACE INTO deleted_messages (peer_id, message_id, from_id, text) 
      VALUES (@p, @m, @f, @t)`, { p: peerId, m: msgId, f: fromId, t: text });
  }
  deletedMsgGet(peerId, msgId) {
    return this.get(`SELECT * FROM deleted_messages WHERE peer_id = @p AND message_id = @m`,
      { p: peerId, m: msgId });
  }

  // ===== Whitelist links =====
  whitelistGet(peerId) {
    return this.all(`SELECT * FROM whitelist_links WHERE peer_id = @p`, { p: peerId });
  }
  whitelistAdd(peerId, domain, owner) {
    this.exec(`INSERT OR REPLACE INTO whitelist_links (peer_id, domain, owner_id) VALUES (@p, @d, @o)`,
      { p: peerId, d: domain, o: owner });
  }
  whitelistDel(peerId, domain) {
    this.exec(`DELETE FROM whitelist_links WHERE peer_id = @p AND domain = @d`, { p: peerId, d: domain });
  }

  // ===== Countries =====
  countries() {
    return this.all(`SELECT * FROM countries ORDER BY members DESC, id`);
  }
  country(id) {
    return this.get(`SELECT * FROM countries WHERE id = @id`, { id });
  }
  countryByOwner(ownerId) {
    return this.get(`SELECT * FROM countries WHERE owner = @o`, { o: ownerId });
  }
  setCountry(id, fields) {
    const keys = Object.keys(fields);
    const set = keys.map(k => `${k} = @${k}`).join(', ');
    this.exec(`UPDATE countries SET ${set} WHERE id = @id`, { ...fields, id });
  }

  // ===== Mafia stats =====
  mafiaStatAdd(userId, field, inc = 1) {
    if (!['games', 'wins', 'mafia_wins', 'kills'].includes(field)) return;
    this.exec(
      `INSERT INTO mafia_stats (user_id, ${field}) VALUES (@u, @v)
       ON CONFLICT(user_id) DO UPDATE SET ${field} = ${field} + @v`,
      { u: userId, v: inc }
    );
  }
  mafiaTop(limit = 10) {
    return this.all(`SELECT * FROM mafia_stats ORDER BY wins DESC, games DESC LIMIT @l`, { l: limit });
  }

  // ===== Elections =====
  electionCandidates(countryId) {
    return this.all(`SELECT * FROM elections_candidates WHERE country_id = @c ORDER BY votes DESC, user_id`, { c: countryId });
  }
  electionCandidate(countryId, userId) {
    return this.get(`SELECT * FROM elections_candidates WHERE country_id = @c AND user_id = @u`, { c: countryId, u: userId });
  }
  electionAddCandidate(countryId, userId, text) {
    this.exec(
      `INSERT OR REPLACE INTO elections_candidates (country_id, user_id, text, votes, date_add) VALUES (@c, @u, @t, 0, @d)`,
      { c: countryId, u: userId, t: text, d: localSqlNow() }
    );
  }
  electionHasVote(countryId, voterId) {
    return this.get(`SELECT * FROM election_votes WHERE country_id = @c AND voter_id = @v`, { c: countryId, v: voterId });
  }
  electionVoteAdd(countryId, voterId, candidateId) {
    this.exec(
      `INSERT OR REPLACE INTO election_votes (country_id, voter_id, candidate_id, date_add) VALUES (@c, @v, @u, @d)`,
      { c: countryId, v: voterId, u: candidateId, d: localSqlNow() }
    );
  }
  electionClear(countryId) {
    this.exec(`DELETE FROM elections_candidates WHERE country_id = @c`, { c: countryId });
    this.exec(`DELETE FROM election_votes WHERE country_id = @c`, { c: countryId });
  }
}

export const db = new DB();