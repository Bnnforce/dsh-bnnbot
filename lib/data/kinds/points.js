/**
 * kinds/points.js — 积分账本（只读）
 *
 * 形状：content/points/<user_id>.json
 * 读写权：readable、writable=owner（本模块只读，写是玩法逻辑的事）
 *
 * @module dsh-bnnbot/data/kinds/points
 */

import { join } from 'node:path';
import { readJson, listFiles } from '../io/read.js';
import { readDir } from '../registry.js';
import { assertId } from '../../shared/valid.js';

/**
 * 读一个人的积分。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} userId
 * @returns {{found:boolean, name:string, balance:number, checkinTotalDays:number, lastCheckinDate:string, lastFortuneDate:string, lastFortuneScore:number, raw:object|null}}
 */
export function readPoints(deps, userId) {
  const id = assertId(userId, 'user_id');
  const file = join(readDir(deps, 'points'), id + '.json');
  const data = readJson(file, null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const str = (v) => (typeof v === 'string' ? v : '');
  if (!data || typeof data !== 'object') {
    return {
      found: false, name: '', balance: 0, checkinTotalDays: 0,
      lastCheckinDate: '', lastFortuneDate: '', lastFortuneScore: 0, raw: null,
    };
  }
  return {
    found: true,
    name: str(data.name),
    balance: num(data.balance),
    checkinTotalDays: num(data.checkin && data.checkin.totalDays),
    lastCheckinDate: str(data.checkin && data.checkin.lastDate),
    lastFortuneDate: str(data.fortune && data.fortune.lastDateKey),
    lastFortuneScore: num(data.fortune && data.fortune.lastScore),
    raw: data,
  };
}

/**
 * 列出账本里的人（只给 id，不读内容）。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {string[]}
 */
export function listPointAccounts(deps) {
  const dir = readDir(deps, 'points');
  return listFiles(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
}
