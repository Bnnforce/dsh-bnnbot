/**
 * kinds/life.js — 生活流（只读）
 *
 * 形状：content/life/group_<gid>/today.jsonl
 *   每行 {"at","hour","activity","detail","mood":{mood,energy}}
 *
 * @module dsh-bnnbot/data/kinds/life
 */

import { join } from 'node:path';
import { mkdirSync, renameSync } from 'node:fs';
import { readJsonl, listFiles } from '../io/read.js';
import { appendLine } from '../io/write.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const MAX_ITEMS = 40;

/**
 * 读今日生活流。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {number} [limit]
 * @returns {{found:boolean, groupId:string, count:number, items:Array<object>, note?:string}}
 */
export function readLife(deps, groupId, limit) {
  const gid = assertId(groupId, 'group_id');
  const dir = join(readDir(deps, 'life'), 'group_' + gid);
  if (!listFiles(dir).includes('today.jsonl')) {
    return { found: false, groupId: gid, count: 0, items: [], note: '没有 today.jsonl' };
  }
  const parsed = readJsonl(join(dir, 'today.jsonl'));
  const all = parsed.items.filter((x) => x && typeof x === 'object');
  const cap = Math.min(Math.max(Number(limit) || 15, 1), MAX_ITEMS);
  const items = all.slice(-cap).map((x) => ({
    hour: Number.isFinite(Number(x.hour)) ? Number(x.hour) : 0,
    activity: String(x.activity || ''),
    detail: String(x.detail || ''),
  }));
  return {
    found: true, groupId: gid, count: all.length, items,
    ...(parsed.skipped ? { note: '跳过 ' + parsed.skipped + ' 行坏数据' } : {}),
  };
}

/**
 * 某群生活流目录（写路径恒为新路径）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function lifeDir(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  return join(kindPath(deps.paths, deps.registry, 'life'), 'group_' + gid);
}

/**
 * 追加一条生活流（跨天自动把 today.jsonl 归档）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {{at:number, hour:number, activity:string, detail:string, mood?:object, dayKey:string}} row
 * @returns {{ok:boolean, path?:string, rotated?:boolean, error?:string}}
 */
export function appendLifeRow(deps, groupId, row) {
  const dir = lifeDir(deps, groupId);
  mkdirSync(dir, { recursive: true });
  const today = join(dir, 'today.jsonl');

  // 跨天轮转：today.jsonl 里最后一行的日期不是今天 → 移到 archive/<那天的>.jsonl
  let rotated = false;
  const parsed = readJsonl(today);
  const rows = parsed.items.filter((x) => x && typeof x === 'object');
  const last = rows[rows.length - 1];
  const lastDay = last && Number.isFinite(Number(last.at)) ? new Date(Number(last.at)) : null;
  if (lastDay) {
    const p = (n) => String(n).padStart(2, '0');
    const lastKey = lastDay.getFullYear() + '-' + p(lastDay.getMonth() + 1) + '-' + p(lastDay.getDate());
    if (lastKey !== row.dayKey) {
      const arch = join(dir, 'archive');
      mkdirSync(arch, { recursive: true });
      try {
        renameSync(today, join(arch, lastKey + '.jsonl'));
        rotated = true;
      } catch { /* 归档失败就继续往 today 写，不丢数据 */ }
    }
  }

  const w = appendLine(today, JSON.stringify({
    at: Number(row.at) || Date.now(),
    hour: Number(row.hour) || 0,
    activity: String(row.activity || ''),
    detail: String(row.detail || ''),
    mood: row.mood && typeof row.mood === 'object' ? row.mood : undefined,
  }));
  return w.ok ? { ok: true, path: today, rotated } : { ok: false, error: w.error };
}
