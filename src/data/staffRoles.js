// Системные роли агентов поддержки (не путать с ролями беседы!)
export const STAFF_ROLES = {
  none:          { level: 0,  name: 'Пользователь',                 prefix: '' },
  agent:         { level: 10, name: 'Агент Поддержки',              prefix: '' },
  senior_agent:  { level: 20, name: 'Старший Агент Поддержки',      prefix: '' },
  dep_curator:   { level: 30, name: 'Заместитель Куратора Агентов', prefix: '' },
  curator:       { level: 40, name: 'Куратор Агентов Поддержки',    prefix: '' },
  dep_head:      { level: 50, name: 'Заместитель Руководителя',     prefix: '' },
  head:          { level: 60, name: 'Руководитель',                 prefix: '' },
  dep_director:  { level: 70, name: 'Заместитель Директора',        prefix: '' },
  director:      { level: 80, name: 'Директор',                     prefix: '' },
  ceo:           { level: 90, name: 'Генеральный Директор',         prefix: '' },
};

export const STAFF_ROLE_ORDER = [
  'none', 'agent', 'senior_agent', 'dep_curator', 'curator',
  'dep_head', 'head', 'dep_director', 'director', 'ceo'
];

// Права по умолчанию для каждой роли
export const STAFF_DEFAULTS = {
  agent:        { access_reports: 1, access_answer: 1 },
  senior_agent: { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1 },
  dep_curator:  { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1 },
  curator:      { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1 },
  dep_head:     { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1, access_givevip: 1 },
  head:         { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1, access_givevip: 1, access_spam: 1, access_getbotstats: 1 },
  dep_director: { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1, access_givevip: 1, access_spam: 1, access_getbotstats: 1, access_sysinfo: 1 },
  director:     { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1, access_givevip: 1, access_spam: 1, access_getbotstats: 1, access_sysinfo: 1, access_fakecmd: 1, access_getquest: 1 },
  ceo:          { access_reports: 1, access_answer: 1, access_closed: 1, access_banreport: 1, access_sysban: 1, access_sysunban: 1, access_sysrole: 1, access_givemoney: 1, access_givevip: 1, access_spam: 1, access_getbotstats: 1, access_sysinfo: 1, access_fakecmd: 1, access_getquest: 1, access_give: 1 },
};

// Алиасы команд назначения системных ролей
export const STAFF_ASSIGN_COMMANDS = {
  giveagent:       'agent',
  givesenior:      'senior_agent',
  givedepcurator:  'dep_curator',
  givecurator:     'curator',
  givedephead:     'dep_head',
  givehead:        'head',
  givedepdirector: 'dep_director',
  givedirector:    'director',
  giveceo:         'ceo',
};

// Минимальный уровень для СИСТЕМНЫХ команд (sysrole, gsysrole, sysban, etc.)
// Заместитель Директора = 70
export const SYS_ADMIN_MIN_LEVEL = 70;

export function getStaffLevel(code) {
  return STAFF_ROLES[code]?.level ?? 0;
}

export function getStaffInfo(code) {
  return STAFF_ROLES[code] || STAFF_ROLES.none;
}

// Проверка: является ли пользователь системным админом уровня >= 70
// Владельцы бота (config.owners) — да, всегда.
export function isSysAdmin(userId, ownersList = []) {
  if (ownersList.includes(userId)) return true;
  const adm = (typeof db !== 'undefined' && db?.admin) ? db.admin(userId) : null;
  if (!adm) return false;
  return getStaffLevel(adm.staff_role) >= SYS_ADMIN_MIN_LEVEL;
}