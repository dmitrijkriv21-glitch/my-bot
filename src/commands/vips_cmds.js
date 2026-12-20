import { db } from '../db/database.js';
import * as api from '../vk/api.js';
import { commandsCheck, getArguments, nickUrl } from '../core/cmdChecker.js';
import { emojiCount, emojiClear } from '../core/utils.js';
import { CommandsHelp } from '../data/commandsList.js';

const cmds = {
  async emoji(ctx) {
    if (!(await commandsCheck(ctx.msg, 0, 'emoji'))) return false;
    if (!db.userIsVip(ctx.msg.FromId)) return ctx.reply('Данная команда доступна только VIP пользователям.');

    const emoji = ctx.args[0];
    if (!emoji || emojiCount(emoji) === 0) return ctx.reply('Вставьте в сообщение эмодзи, которое хотите установить в ник.');

    const m = db.member(ctx.msg.PeerId, ctx.msg.FromId);
    const clean = emojiClear(m.nick || '');
    const newNick = (emoji + ' ' + clean).trim();
    db.setNick(ctx.msg.PeerId, ctx.msg.FromId, newNick);
    db.log(ctx.msg.PeerId, 10, ctx.msg.FromId, ctx.msg.FromId, 'установил никнейм', newNick, m.nick || '');
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} установил себе в никнейм эмодзи.<br><br>Новый никнейм: ${newNick}`);
    return true;
  },

  async enick(ctx) {
    if (!(await commandsCheck(ctx.msg, 20, 'enick'))) return false;
    if (!db.userIsVip(ctx.msg.FromId)) return ctx.reply('Данная команда доступна только VIP пользователям.');

    const [targetStr, ...emojiArr] = ctx.args;
    const target = await api.resolveId(ctx.msg.ReplyMessage?.from_id || targetStr);
    const emoji = emojiArr.join(' ') || (ctx.msg.ReplyMessage ? targetStr : '');
    if (!target || !emoji || emojiCount(emoji) === 0) return ctx.reply(CommandsHelp.enick);

    const tm = db.member(ctx.msg.PeerId, target);
    const clean = emojiClear(tm.nick || '');
    const newNick = (emoji + ' ' + clean).trim();
    db.setNick(ctx.msg.PeerId, target, newNick);
    await ctx.reply(`${nickUrl(ctx.msg.PeerId, ctx.msg.FromId)} добавил эмодзи в никнейм ${nickUrl(ctx.msg.PeerId, target)}.`);
    return true;
  }
};

export async function handle(ctx) {
  if (cmds[ctx.command]) {
    await cmds[ctx.command](ctx);
    return true;
  }
  return false;
}