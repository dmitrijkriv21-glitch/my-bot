import { keyboard } from '../vk/api.js';

export const BTN = {
  GREEN: 'positive',
  BLUE: 'primary',
  WHITE: 'secondary',
  RED: 'negative'
};

// rows: [[{label, command, color, type?}], ...]
export function kb(rows, opts = {}) {
  return keyboard(rows, opts);
}

export function kbOne(buttons, opts = {}) {
  return kb([buttons], opts);
}