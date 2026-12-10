/**
 * kinds/diary.js — 日记（只读）
 *
 * 形状：content/diary/<角色名>/<group_id 前 8 位>/<YYYY-MM-DD>.md
 *
 * 角色名是变量（换人格就变），群目录只用 gid 前 8 位做短码 —— 所以是「找」不是「拼」。
 *
 * @module dsh-bnnbot/data/kinds/diary
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readText, listFiles, listDirs, isFile } from '../io/read.js';
import { writeTextAtomic } from '../io/write.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const MAX_CHARS = 4000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 找到某个群的日记目录。
 *
 * @param {string} root content/diary 绝对路径
 * @param {string} groupId
 * @returns {string|null}
 */
export function findDiaryDir(root, groupId) {
  const short = groupId.slice(0, 8).toUpperCase();
  const personas = listDirs(root);
  for (const persona of personas) {
    const direct = join(root, persona, short);
    if (listFiles(direct).length > 0) return direct;
  }
  for (const persona of personas) {
    for (const sub of listDirs(join(root, persona))) {
      if (sub.toLowerCase().startsWith(short.toLowerCase())) {
        const dir = join(root, persona, sub);
        if (listFiles(dir).length > 0) return dir;
      }
    }
  }
  return null;
}

/**
 * 列出某群写了哪些天。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string[]} YYYY-MM-DD，升序
 */
export function listDiaryDays(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const dir = findDiaryDir(readDir(deps, 'diary'), gid);
  if (!dir) return [];
  return listFiles(dir)
    .filter((f) => f.endsWith('.md') && DATE_RE.test(f.replace(/\.md$/, '')))
    .map((f) => f.replace(/\.md$/, ''))
    .sort();
}

/**
 * 读某一天的日记；不填日期 = 最近一篇。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} [date]
 * @returns {{found:boolean, groupId:string, date:string, text:string, availableDays:number, truncated:boolean, note?:string}}
 */
export function readDiary(deps, groupId, date) {
  const gid = assertId(groupId, 'group_id');
  const root = readDir(deps, 'diary');
  const dir = findDiaryDir(root, gid);
  if (!dir) return { found: false, groupId: gid, date: '', text: '', availableDays: 0, truncated: false, note: '没有这个群的日记目录' };

  const days = listFiles(dir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
  const asked = String(date || '').trim();
  let day = '';
  if (asked) {
    if (!DATE_RE.test(asked)) throw new Error('date 必须是 YYYY-MM-DD');
    if (days.includes(asked)) day = asked;
  } else {
    day = days.sort().slice(-1)[0] || '';
  }
  if (!day) return { found: false, groupId: gid, date: asked, text: '', availableDays: days.length, truncated: false, note: '这一天没有日记' };

  const file = join(dir, day + '.md');
  if (!isFile(file)) return { found: false, groupId: gid, date: day, text: '', availableDays: days.length, truncated: false, note: '文件不存在' };
  const raw = readText(file, '').trim();
  const truncated = raw.length > MAX_CHARS;
  return {
    found: true,
    groupId: gid,
    date: day,
    text: truncated ? raw.slice(0, MAX_CHARS) : raw,
    availableDays: days.length,
    truncated,
  };
}

/**
 * 取当前人格目录名：配置优先，其次已有目录，最后 default。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @returns {string}
 */
export function personaDirOf(deps) {
  const fromCfg = String((deps.config && deps.config.personaName) || '').trim();
  if (fromCfg) return fromCfg.replace(/[\\/]/g, '');
  const dirs = listDirs(readDir(deps, 'diary'));
  if (dirs.length) return dirs[0];
  return 'default';
}

/**
 * 写某天的日记（写路径恒为新路径）。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {string} groupId
 * @param {string} date YYYY-MM-DD
 * @param {string} text
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeDiary(deps, groupId, date, text) {
  const gid = assertId(groupId, 'group_id');
  const day = String(date || '').trim();
  if (!DATE_RE.test(day)) return { ok: false, error: 'date 必须是 YYYY-MM-DD' };
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: '空正文拒绝写入' };
  const dir = join(kindPath(deps.paths, deps.registry, 'diary'), personaDirOf(deps), gid.slice(0, 8).toUpperCase());
  mkdirSync(dir, { recursive: true });
  const file = join(dir, day + '.md');
  const w = writeTextAtomic(file, body + '\n');
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}
