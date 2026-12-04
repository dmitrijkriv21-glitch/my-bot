export const config = {
  // Токен группы (Управление → Работа с API → Создать ключ)
  token: process.env.VK_TOKEN || 'vk1.a.8MCKXKSpMDQc0sqMd2ndXVTOJBpXGKz9I_KwDaLlADwjN2MH8b4z5Plv8Y2IVfB7r0mtRC_c6nfS3LQLWeX2YCc4a5wkeQY0cU24y7DtcciTcAtT5CNrfOHqPt2ve-GInKmToqHT0jMTDLdRezVmwlXLHKCnVsliu024WFH4NfV0MLXr20Q-NOVYTPvpj0Izjlr7ctMmPex7ifHN4ml7vQ',

  // ID группы (без минуса)
  groupId: Number(process.env.VK_GROUP_ID) || 236827296,

  // Super-админы бота (через запятую)
  owners: (process.env.OWNERS || '820345193').split(',').map(Number),

  // ChatID (peer_id беседы = 2000000000 + chat_id)
  chatId: 2_000_000_000,

  // Короткий ID бота (используется как -groupId)
  get botId() { return -this.groupId; },

  // Префиксы команд
  prefixes: ['!', '/', '+', '-'],

  // БД
  dbPath: './bot.db',

  // LongPoll
  lpWait: 25,

  // Курс евро (для обмена)
  euroCourse: 90,

  // Цена VIP в рублях
  rateVip: 500_000,

  // Цена рейтинга в рублях
  rateRating: 1_000,

  // Пользовательский токен для команд, требующих VK API от имени пользователя
  // (например, /stickers — gifts.getCatalog). Оставь пустым, если не нужно.
  tokenUser: process.env.VK_USER_TOKEN || '',
  tokenUserId: Number(process.env.VK_USER_ID) || 0,

  // VIP лимиты
  vip: {
    peersBase: 4,
    unitesBase: 4,
    peersVip: [7, 12, 16, 20, 25],
    unitesVip: [6, 9, 12, 15, 18],
  }
};