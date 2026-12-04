import axios from 'axios';
import { config } from '../../config.js';
import { call } from './api.js';

export class LongPoll {
  constructor() {
    this.server = null;
    this.key = null;
    this.ts = null;
  }

  async init() {
    const res = await call('groups.getLongPollServer', { group_id: config.groupId });
    if (!res) return false;
    this.server = res.server;
    this.key = res.key;
    this.ts = res.ts;
    console.log('[LP] Инициализирован');
    return true;
  }

  async poll() {
    try {
      const { data } = await axios.get(this.server, {
        params: { act: 'a_check', key: this.key, ts: this.ts, wait: config.lpWait },
        timeout: (config.lpWait + 10) * 1000
      });
      if (data.failed) {
        console.log('[LP] Failed, reinit');
        await this.init();
        return [];
      }
      this.ts = data.ts;
      return data.updates || [];
    } catch (e) {
      console.error('[LP]', e.message);
      await this.init();
      return [];
    }
  }
}