/**
 * domain/misc — 小能力（去年今天 / 状态 / 自检）
 *
 * 都是只读聚合，数据全走 data 层。
 *
 * @module dsh-bnnbot/domain/misc
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { listHistoryDays, readHistory } from '../../data/kinds/history.js';
import { listPeople } from '../../data/kinds/people.js';
import { readMoodAxes } from '../../data/kinds/mood.js';
import { listBirthdays } from '../../data/kinds/birthday.js';
import { listKnownGroups } from '../../data/kinds/members.js';
import { listPointAccounts } from '../../data/kinds/points.js';
import { dayKeyOf } from '../../persona/time.mjs';

/**
 * 去年今天：同一个「月-日」的历史消息。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{groupId:string, now?:number, limit?:number}} input
 * @returns {{found:boolean, dates:string[], items:Array<{date:string,name:string,text:string}>}}
 */
export function onThisDay(deps, input) {
  const now = Number(input.now) || Date.now();
  const md = dayKeyOf(now).slice(5);
  const year = dayKeyOf(now).slice(0, 4);
  const limit = Math.min(Math.max(Number(input.limit) || 20, 1), 50);
  const days = listHistoryDays(deps, input.groupId)
    .filter((d) => d.slice(5) === md && d.slice(0, 4) !== year);
  const items = [];
  for (const d of days) {
    const r = readHistory(deps, input.groupId, d, { limit: 20 });
    for (const it of r.items || []) {
      if (!it.text) continue;
      items.push({ date: d, name: it.name, text: it.text });
      if (items.length >= limit) break;
    }
    if (items.length >= limit) break;
  }
  return { found: items.length > 0, dates: days, items };
}

/**
 * 状态总览。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @returns {object}
 */
export function statusOf(deps) {
  const groups = listKnownGroups(deps);
  const accounts = (() => { try { return listPointAccounts(deps) || []; } catch { return []; } })();
  const people = (() => { try { return listPeople(deps) || []; } catch { return []; } })();
  const mood = (() => { try { return readMoodAxes(deps); } catch { return { found: false }; } })();
  let birthdayEntries = 0;
  try {
    for (const gid of groups) birthdayEntries += (listBirthdays(deps, gid) || []).length;
  } catch { /* 忽略 */ }
  return {
    groups: groups.length,
    accounts: accounts.length,
    people: people.length,
    birthdayEntries,
    mood: mood.found ? { samples: mood.samples, axes: mood.axes } : null,
    dataRoot: deps.paths.userData,
  };
}

/**
 * 自检：注册表 vs 磁盘。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{ok:boolean, entries:number, present:number, missing:Array<object>}}
 */
export function selfCheck(deps) {
  const sections = ['kinds', 'configs', 'states', 'logs', 'caches'];
  const reg = deps.registry || {};
  const missing = [];
  let entries = 0;
  let present = 0;
  for (const section of sections) {
    for (const [id, e] of Object.entries(reg[section] || {})) {
      entries += 1;
      const p = e && typeof e.path === 'string' ? e.path : '';
      if (!p) { missing.push({ section, id, path: '(path 缺失)' }); continue; }
      const abs = join(deps.paths.userData, p);
      if (existsSync(abs)) present += 1;
      else missing.push({ section, id, path: p });
    }
  }
  return { ok: missing.length === 0, entries, present, missing };
}
