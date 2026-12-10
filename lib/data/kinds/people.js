/**
 * kinds/people.js — 群友小传（只读）
 *
 * 形状：content/people/<user_id>.md（一段人物素描，无 front-matter）
 *
 * @module dsh-bnnbot/data/kinds/people
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readText, isFile, listFiles } from '../io/read.js';
import { writeTextAtomic } from '../io/write.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const MAX_CHARS = 4000;

/**
 * 读一个小传。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} userId
 * @returns {{found:boolean, userId:string, text:string, truncated:boolean, note?:string}}
 */
export function readPeople(deps, userId) {
  const id = assertId(userId, 'user_id');
  const file = join(readDir(deps, 'people'), id + '.md');
  if (!isFile(file)) return { found: false, userId: id, text: '', truncated: false, note: '没有小传文件' };
  const raw = readText(file, '').trim();
  const truncated = raw.length > MAX_CHARS;
  return { found: true, userId: id, text: truncated ? raw.slice(0, MAX_CHARS) : raw, truncated };
}

/**
 * 有小传的人。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {string[]}
 */
export function listPeople(deps) {
  return listFiles(readDir(deps, 'people'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.replace(/\.md$/, ''));
}

/**
 * 写小传（整篇替换，原子写）。
 *
 * 路径恒为新路径（kindPath），不跟读路径的旧位置回退 —— 写只写一处。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} userId
 * @param {string} text
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writePeople(deps, userId, text) {
  const id = assertId(userId, 'user_id');
  const dir = kindPath(deps.paths, deps.registry, 'people');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, id + '.md');
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: '小传内容不能为空' };
  const w = writeTextAtomic(file, body + '\n');
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}
