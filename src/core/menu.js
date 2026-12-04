import { cache } from './cache.js';

export const MENU = {
  NIL: 0,
  SETUP_MAIN: 1,
  SETUP_STEP2: 2,
  SETUP_STEP3: 3,
  EDITUNITY_SETNAME: 4,
  EDITUNITY_SETDESCRIPTION: 5,
  EDITCMD: 6,
  GEDITCMD: 7,
  ADMIN_ANSWER_REPORT: 8,
};

export function getMenu(userId) {
  return cache.get(`menu_${userId}`) || 0;
}

export function setMenu(userId, menu) {
  cache.set(`menu_${userId}`, menu, 20);
}