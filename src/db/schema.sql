-- ==============================
-- БЕСЕДЫ
-- ==============================
CREATE TABLE IF NOT EXISTS peers (
  peer_id           INTEGER PRIMARY KEY,
  owner             INTEGER NOT NULL DEFAULT 0,
  inviter           INTEGER NOT NULL DEFAULT 0,
  active            INTEGER NOT NULL DEFAULT 0,
  title             TEXT DEFAULT '',
  current_members   INTEGER DEFAULT 0,
  vip               TEXT,
  welcome_text      TEXT DEFAULT '0',
  rules_text        TEXT DEFAULT '0',
  silence           INTEGER NOT NULL DEFAULT 0,
  in_pool           INTEGER NOT NULL DEFAULT 0,
  group_id          INTEGER NOT NULL DEFAULT 0,
  access_token      TEXT DEFAULT '',
  set_kickexit      INTEGER NOT NULL DEFAULT 1,
  set_kickexitrole  INTEGER NOT NULL DEFAULT 0,
  set_kickinviter   INTEGER NOT NULL DEFAULT 0,
  set_inviterrole   INTEGER NOT NULL DEFAULT 0,
  set_kickphotos    INTEGER NOT NULL DEFAULT 0,
  set_kickposts     INTEGER NOT NULL DEFAULT 0,
  set_kicklinks     INTEGER NOT NULL DEFAULT 0,
  set_kickobscen    INTEGER NOT NULL DEFAULT 0,
  set_kicknsfw      INTEGER NOT NULL DEFAULT 0,
  set_kickexitgroup INTEGER NOT NULL DEFAULT 0,
  set_exitremovenick INTEGER NOT NULL DEFAULT 0,
  set_action_activity INTEGER NOT NULL DEFAULT 0,
  set_typemute      INTEGER NOT NULL DEFAULT 1,
  set_mentions      INTEGER NOT NULL DEFAULT 1,
  set_games         INTEGER NOT NULL DEFAULT 1,
  date_reg          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  date_last         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sys_mention_worker INTEGER DEFAULT 0,
  sys_mention_date  TEXT DEFAULT '',
  sys_mention_comment TEXT DEFAULT '',
  sys_mention_non_active INTEGER DEFAULT 0,
  log_peer          INTEGER NOT NULL DEFAULT 0,
  captcha           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS peer_members (
  peer_id         INTEGER NOT NULL,
  user_id         INTEGER NOT NULL,
  priority        INTEGER NOT NULL DEFAULT 0,
  nick            TEXT,
  warns           INTEGER NOT NULL DEFAULT 0,
  mute            TEXT,
  gamemode        INTEGER NOT NULL DEFAULT 0,
  gamemode_by     INTEGER NOT NULL DEFAULT 0,
  no_mention      INTEGER NOT NULL DEFAULT 0,
  leave_peer      INTEGER NOT NULL DEFAULT 0,
  job             TEXT DEFAULT '0',
  date_reg        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (peer_id, user_id)
);

CREATE TABLE IF NOT EXISTS role_names (
  peer_id     INTEGER NOT NULL,
  priority    INTEGER NOT NULL,
  name        TEXT NOT NULL,
  admin       INTEGER NOT NULL DEFAULT 0,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (peer_id, priority)
);

CREATE TABLE IF NOT EXISTS warns (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  admin_id   INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  date_add   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  date_expire TEXT
);

CREATE TABLE IF NOT EXISTS bans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  admin_id   INTEGER NOT NULL,
  reason     TEXT,
  date_unban TEXT,
  date_add   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS logs (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id   INTEGER NOT NULL,
  user_id   INTEGER NOT NULL,
  target_id INTEGER DEFAULT 0,
  type      INTEGER NOT NULL DEFAULT 0,
  text      TEXT NOT NULL,
  data1     TEXT,
  data2     TEXT,
  date_log  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS accounts (
  userid         INTEGER PRIMARY KEY,
  rubs           INTEGER NOT NULL DEFAULT 1000,
  euros          INTEGER NOT NULL DEFAULT 0,
  dollars        INTEGER NOT NULL DEFAULT 0,
  rating         INTEGER NOT NULL DEFAULT 0,
  level          INTEGER NOT NULL DEFAULT 1,
  energy         INTEGER NOT NULL DEFAULT 10,
  country        INTEGER NOT NULL DEFAULT 0,
  vip_type       INTEGER NOT NULL DEFAULT 0,
  vip            TEXT,
  chanse_kazino  INTEGER NOT NULL DEFAULT 5,
  accept_ls      INTEGER NOT NULL DEFAULT 0,
  ban_report     INTEGER NOT NULL DEFAULT 0,
  access_token   TEXT DEFAULT '',
  date_bonus_last TEXT,
  date_reg_vk    TEXT DEFAULT '',
  bank           INTEGER NOT NULL DEFAULT 0,
  bank_date      TEXT
);

CREATE TABLE IF NOT EXISTS bot_bans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL UNIQUE,
  type_ban   INTEGER NOT NULL DEFAULT 1,
  banned_by  INTEGER NOT NULL,
  reason     TEXT,
  comment    TEXT,
  date_unban TEXT,
  mention    INTEGER NOT NULL DEFAULT 0,
  date_add   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pools (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id    INTEGER NOT NULL,
  name        TEXT DEFAULT 'Объединение',
  description TEXT DEFAULT '',
  peers       INTEGER NOT NULL DEFAULT 0,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id       INTEGER NOT NULL,
  peer_id       INTEGER NOT NULL,
  closed        INTEGER NOT NULL DEFAULT 0,
  worker        INTEGER NOT NULL DEFAULT 0,
  mark          INTEGER NOT NULL DEFAULT -1,
  category      TEXT NOT NULL DEFAULT 'Общее',
  last_activity TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS report_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id  INTEGER NOT NULL,
  from_id    INTEGER NOT NULL,
  message    TEXT NOT NULL DEFAULT 'nil',
  attachments INTEGER NOT NULL DEFAULT 0,
  is_worker  INTEGER NOT NULL DEFAULT 0,
  date_created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS report_attachments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id           INTEGER NOT NULL,
  report_id         INTEGER NOT NULL,
  report_message_id INTEGER NOT NULL,
  from_id           INTEGER NOT NULL,
  type              TEXT NOT NULL DEFAULT 'photo',
  access_key        TEXT,
  photo_id          INTEGER,
  photo_album_id    INTEGER,
  photo_owner_id    INTEGER,
  photo_user_id     INTEGER,
  photo_text        TEXT
);

CREATE TABLE IF NOT EXISTS closepeer_attachments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id           INTEGER NOT NULL,
  from_id           INTEGER NOT NULL,
  type              TEXT NOT NULL DEFAULT 'photo',
  access_key        TEXT,
  photo_id          INTEGER,
  photo_album_id    INTEGER,
  photo_owner_id    INTEGER,
  photo_user_id     INTEGER,
  photo_text        TEXT,
  text              TEXT
);

CREATE TABLE IF NOT EXISTS admins (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id              INTEGER NOT NULL UNIQUE,
  staff_role           TEXT NOT NULL DEFAULT 'agent',
  admin                INTEGER NOT NULL DEFAULT 0,
  answers              INTEGER NOT NULL DEFAULT 0,
  marks                INTEGER NOT NULL DEFAULT 0,
  access_sysinfo       INTEGER NOT NULL DEFAULT 0,
  access_answer        INTEGER NOT NULL DEFAULT 0,
  access_banreport     INTEGER NOT NULL DEFAULT 0,
  access_closed        INTEGER NOT NULL DEFAULT 0,
  access_reports       INTEGER NOT NULL DEFAULT 0,
  access_give          INTEGER NOT NULL DEFAULT 0,
  access_sysban        INTEGER NOT NULL DEFAULT 0,
  access_sysunban      INTEGER NOT NULL DEFAULT 0,
  access_sysrole       INTEGER NOT NULL DEFAULT 0,
  access_givevip       INTEGER NOT NULL DEFAULT 0,
  access_givemoney     INTEGER NOT NULL DEFAULT 0,
  access_fakecmd       INTEGER NOT NULL DEFAULT 0,
  access_getbotstats   INTEGER NOT NULL DEFAULT 0,
  access_spam          INTEGER NOT NULL DEFAULT 0,
  access_getquest      INTEGER NOT NULL DEFAULT 0,
  access_unbanreport   INTEGER NOT NULL DEFAULT 0,
  expire               TEXT,
  added_by             INTEGER NOT NULL DEFAULT 0,
  date_add             TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS questions (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  INTEGER NOT NULL,
  from_id  INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer   TEXT DEFAULT '',
  date_add TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS slaves (
  user_id       INTEGER PRIMARY KEY,
  owner         INTEGER NOT NULL DEFAULT 0,
  cost          INTEGER NOT NULL DEFAULT 1000,
  job           TEXT DEFAULT 'Грузчик',
  job_pay       INTEGER NOT NULL DEFAULT 100,
  armours       INTEGER NOT NULL DEFAULT 0,
  armour        TEXT,
  date_last_zp  TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marriages (
  peer_id    INTEGER NOT NULL,
  husband    INTEGER NOT NULL,
  wife       INTEGER NOT NULL,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS property (
  user_id     INTEGER PRIMARY KEY,
  house       INTEGER DEFAULT 0,
  car         INTEGER DEFAULT 0,
  boat        INTEGER DEFAULT 0,
  airplane    INTEGER DEFAULT 0,
  helicopter  INTEGER DEFAULT 0,
  smartphone  INTEGER DEFAULT 0,
  computer    INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS custom_cmds (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id     INTEGER NOT NULL,
  command     TEXT NOT NULL,
  args        TEXT DEFAULT '',
  target_cmd  TEXT NOT NULL,
  type_cmd    TEXT NOT NULL DEFAULT 'text',
  paramesTargetId TEXT DEFAULT '',
  UNIQUE(peer_id, command)
);

CREATE TABLE IF NOT EXISTS rules_cmds (
  peer_id  INTEGER NOT NULL,
  command  TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  admin    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (peer_id, command)
);

CREATE TABLE IF NOT EXISTS stats (
  peer_id      INTEGER NOT NULL,
  date_create  TEXT NOT NULL,
  user_id      INTEGER NOT NULL DEFAULT -1,
  messages     INTEGER NOT NULL DEFAULT 0,
  commands     INTEGER NOT NULL DEFAULT 0,
  words        INTEGER NOT NULL DEFAULT 0,
  obscen_words INTEGER NOT NULL DEFAULT 0,
  symbols      INTEGER NOT NULL DEFAULT 0,
  voices       INTEGER NOT NULL DEFAULT 0,
  photos       INTEGER NOT NULL DEFAULT 0,
  videos       INTEGER NOT NULL DEFAULT 0,
  audios       INTEGER NOT NULL DEFAULT 0,
  posts        INTEGER NOT NULL DEFAULT 0,
  stickers     INTEGER NOT NULL DEFAULT 0,
  smiles       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (peer_id, date_create, user_id)
);

CREATE TABLE IF NOT EXISTS deleted_messages (
  peer_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  from_id    INTEGER NOT NULL,
  text       TEXT NOT NULL,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (peer_id, message_id)
);

CREATE TABLE IF NOT EXISTS whitelist_links (
  peer_id    INTEGER NOT NULL,
  domain     TEXT NOT NULL,
  owner_id   INTEGER NOT NULL,
  date_add   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (peer_id, domain)
);

CREATE TABLE IF NOT EXISTS countries (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  short_name   TEXT NOT NULL,
  owner        INTEGER NOT NULL DEFAULT 0,
  rubles       INTEGER NOT NULL DEFAULT 0,
  dollars      INTEGER NOT NULL DEFAULT 0,
  euros        INTEGER NOT NULL DEFAULT 0,
  members      INTEGER NOT NULL DEFAULT 0,
  area         INTEGER NOT NULL DEFAULT 0,
  tax_income   INTEGER NOT NULL DEFAULT 13,
  tax_vat      INTEGER NOT NULL DEFAULT 20,
  tax_services INTEGER NOT NULL DEFAULT 6,
  tax_kazino   INTEGER NOT NULL DEFAULT 30,
  average_zp   INTEGER NOT NULL DEFAULT 50000,
  date_tax     TEXT
);

CREATE TABLE IF NOT EXISTS promos_quests (
  post_id INTEGER PRIMARY KEY,
  type TEXT NOT NULL DEFAULT '',
  quest TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS promos_successed (
  user_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  payed INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS botflooders (
  id INTEGER PRIMARY KEY,
  priority INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id INTEGER NOT NULL,
  from_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  date_create TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings_houses (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_cars (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_boats (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_airplanes (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_helicopters (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_smartphones (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings_computers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS achievements (
  user_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  date_get TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, code)
);

CREATE TABLE IF NOT EXISTS daily_quests (
  user_id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  target INTEGER NOT NULL DEFAULT 1,
  progress INTEGER NOT NULL DEFAULT 0,
  reward INTEGER NOT NULL DEFAULT 0,
  claimed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mafia_stats (
  user_id INTEGER PRIMARY KEY,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  mafia_wins INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS elections_candidates (
  country_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  votes INTEGER NOT NULL DEFAULT 0,
  date_add TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (country_id, user_id)
);

CREATE TABLE IF NOT EXISTS election_votes (
  country_id INTEGER NOT NULL,
  voter_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  date_add TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (country_id, voter_id)
);

CREATE INDEX IF NOT EXISTS idx_peer_members ON peer_members(peer_id, user_id);
CREATE INDEX IF NOT EXISTS idx_bans ON bans(peer_id, user_id);
CREATE INDEX IF NOT EXISTS idx_warns ON warns(peer_id, user_id, deleted);
CREATE INDEX IF NOT EXISTS idx_logs ON logs(peer_id, id);
CREATE INDEX IF NOT EXISTS idx_stats ON stats(peer_id, date_create);
CREATE INDEX IF NOT EXISTS idx_admins ON admins(user_id, staff_role);