import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { config } from '../../config.js';
import { checkCommandFlood } from '../core/antiflood.js';
import { runFilters } from '../core/filters.js';
import { getMenu, MENU } from '../core/menu.js';
import { AnalogsCommands } from '../data/commandsList.js';

import * as userCmds from './user_cmds.js';
import * as helperCmds from './helper_cmds.js';
import * as moderCmds from './moder_cmds.js';
import * as adminCmds from './admin_cmds.js';
import * as gladminCmds from './gladmin_cmds.js';
import * as ownerCmds from './owner_cmds.js';
import * as vipsCmds from './vips_cmds.js';
import * as lsCmds from './ls_cmds.js';
import * as gamesCmds from './games_cmds.js';
import * as mafiaCmds from './games_mafia.js';

const ALIAS_MAP = (() => {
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

function resolveCommand(raw) {
  const low = (raw || '').toLowerCase();
  return ALIAS_MAP.get(low) || low;
}

function extractPayloadExecute(payload) {
  if (!payload) return null;
  try {
    const p = typeof payload === 'string' ? JSON.parse(payload) : payload;
    if (p && typeof p.execute === 'string' && p.execute.length > 0) return p.execute;
    return null;
  } catch {
    return null;
  }
}

const START_REGEX = /^[!/+\-]?\s*(start|старт|начать|запустить)$/i;

// Универсальный ctx.reply: всегда reply на сообщение пользователя
function makeCtx(msg, parts, command) {
  return {
    msg, args: parts, command,
    reply: (text, opts = {}) => api.sendMessage(msg.PeerId, text, {
      ...opts,
      replyTo: opts.replyTo ?? msg.ConversationMessageId,
    }),
    edit: (text, cmid, opts) => api.editMessage(msg.PeerId, cmid, text, opts),
  };
}

export async function handle(msg) {
  // 0. Подмена текста из payload (для callback и текстовых кнопок)
  if (msg.Payload) {
    const execute = extractPayloadExecute(msg.Payload);
    if (execute) msg.Text = '!' + execute;
  }

  // 1. СТАРТ - приоритет №1
  if (START_REGEX.test((msg.Text || '').trim())) {
    if (msg.IsChat) {
      const startCtx = makeCtx(msg, [], 'start');
      try { await userCmds.handle(startCtx); } catch (e) { console.error('[START]', e); }
      return;
    }
    return;
  }

  // 2. Действия
  if (msg.ActionType === 'chat_invite_user') return handleInvite(msg);
  if (msg.ActionType === 'chat_kick_user') return handleKick(msg);

  // 3. Игнор бота
  if (msg.FromId === config.botId) return;

  // 4. Бан бота
  const botBan = db.botBan(msg.FromId);
  if (botBan) {
    if (botBan.type_ban === 1 && msg.IsChat && !config.owners.includes(msg.FromId)) {
      const kick = await api.kickUser(msg.PeerId, msg.FromId);
      const urls = await api.getNames([msg.FromId]);
      if (kick === null) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} в чёрном списке бота, но имеет права администратора.<br><br>` +
          `Бот перевел беседу в статус 'не активирована'. Удалите участника и активируйте заново - /start.`,
          { replyTo: msg.ConversationMessageId }
        );
        db.setPeer(msg.PeerId, { active: 0 });
      } else {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, urls[msg.FromId] || 'Пользователь')} в чёрном списке, исключён.<br><br>Обратное добавление - подозрительное действие.`,
          { replyTo: msg.ConversationMessageId }
        );
      }
      return;
    }
    if (botBan.type_ban === 4 && !config.owners.includes(msg.FromId)) {
      const text = (msg.Text || '').toLowerCase().slice(1).split(' ')[0];
      const blocked = ['ping','try','report','online','checkban','kick','zov','ban','gkick','gban','pin','unpin','setup','addunity','removeunity','peertoken','inactive','delete','pay','bonus','рулетка','казино','обмен'];
      if (blocked.includes(text)) return;
    }
    if (botBan.type_ban === 2 || botBan.type_ban === 3) {
      if (!botBan.mention && msg.IsChat) {
        await api.sendMessage(msg.PeerId,
          `${api.mention(msg.FromId, 'Пользователь')} в чёрном списке бота.<br><br>При дальнейшем нахождении - беседа в опасности, бот не реагирует на команды.`,
          { replyTo: msg.ConversationMessageId }
        );
        db.exec(`UPDATE bot_bans SET mention = 1 WHERE user_id = @u`, { u: msg.FromId });
      }
      return;
    }
  }

  // 5. ЛС / staff / owner - ls_cmds
  const isOwner = config.owners.includes(msg.FromId);
  const adm = db.admin(msg.FromId);
  if (!msg.IsChat || isOwner || adm) {
    const handled = await lsCmds.handleLS(msg);
    if (handled === true) return;
    if (!msg.IsChat) return;
  }

  // 6. Проверка активации
  const peer = db.peer(msg.PeerId);
  if (!peer.active) return;

  // 7. Мут / тишина
  const member = db.member(msg.PeerId, msg.FromId);
  if (member.mute && new Date(member.mute) > new Date()) {
    if (peer.set_typemute === 2) await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
    else await api.kickUser(msg.PeerId, msg.FromId);
    return;
  }
  if (peer.silence && member.priority === 0) {
    if (peer.silence === 1) await api.kickUser(msg.PeerId, msg.FromId);
    else await api.deleteMessage(msg.PeerId, msg.ConversationMessageId);
    return;
  }

  // 8. Меню
  const menu = getMenu(msg.FromId);
  if (menu !== MENU.NIL && !config.prefixes.includes((msg.Text || ' ')[0] || ' ')) {
    return handleMenu(msg, menu);
  }

  // 9. Только команды
  const prefix = (msg.Text || ' ')[0];
  if (!config.prefixes.includes(prefix)) return;

  const parts = msg.Text.slice(1).trim().split(/\s+/);
  const rawCommand = (parts.shift() || '').toLowerCase();
  if (!rawCommand) return;

  const command = resolveCommand(rawCommand);

  // 10. Антифлуд
  const flood = checkCommandFlood(msg.FromId, msg.PeerId, command, 3);
  if (!flood.allowed) {
    if (flood.sendMessage) {
      await api.sendMessage(msg.PeerId, flood.sendMessage, { replyTo: msg.ConversationMessageId });
    }
    return;
  }

  // 11. Фильтры
  if (!(await runFilters(msg, api))) return;

  // 12. Контекст
  const ctx = makeCtx(msg, parts, command);

  // 13. Роутинг
  try {
    if (await userCmds.handle(ctx)) return;
    if (await mafiaCmds.handle(ctx)) return;
    if (await gamesCmds.handle(ctx)) return;
    if (await vipsCmds.handle(ctx)) return;
    if (await helperCmds.handle(ctx)) return;
    if (await moderCmds.handle(ctx)) return;
    if (await adminCmds.handle(ctx)) return;
    if (await gladminCmds.handle(ctx)) return;
    if (await ownerCmds.handle(ctx)) return;
  } catch (e) {
    console.error('[HANDLE]', e);
  }
}

async function handleInvite(msg) {
  if (msg.ActionMemberId === config.botId) {
    const kb = api.keyboard([[
      { label: 'НАЧАТЬ', command: 'start', color: 'positive', type: 'callback' }
    ]]);
    await api.sendMessage(msg.PeerId,
      'Для активации выдайте права администратора боту, затем нажмите кнопку «НАЧАТЬ» или введите /старт.<br><br>' +
      'Список команд: https://vk.ru/@fluxmanager-flux-komandy-bota<br>' +
      'Как начать: https://vk.ru/@fluxmanager-flux-komandy-bota',
      { keyboard: kb }
    );
    db.setPeer(msg.PeerId, { inviter: msg.FromId });
    return;
  }
  const peer = db.peer(msg.PeerId);
  if (peer.welcome_text && peer.welcome_text !== '0') {
    await api.sendMessage(msg.PeerId, 'Приветствие администратора беседы:<br><br>' + peer.welcome_text);
  }
}

async function handleKick(msg) {}

async function handleMenu(msg, menu) {
  switch (menu) {
    case MENU.SETUP_MAIN: return ownerCmds.setupStep1(msg);
    case MENU.SETUP_STEP2: return ownerCmds.setupStep2(msg);
    case MENU.SETUP_STEP3: return ownerCmds.setupStep3(msg);
    case MENU.EDITCMD: return ownerCmds.editcmdStep(msg);
    case MENU.GEDITCMD: return ownerCmds.geditcmdStep(msg);
    case MENU.ADMIN_ANSWER_REPORT: return lsCmds.answerTicketStep(msg);
  }
}