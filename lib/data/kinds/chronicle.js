/**
 * kinds/chronicle.js — 群史（只读）
 *
 * 形状：
 *   content/chronicle/group_<gid>/chronicle.md   人读的叙述
 *   content/chronicle/group_<gid>/events.jsonl   {id,date,startAt,endAt,participants,msgCount,score,qualified}
 *
 * @module dsh-bnnbot/data/kinds/chronicle
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readText, readJsonl, isFile } from '../io/read.js';
import { writeTextAtomic, appendLine } from '../io/write.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const MAX_CHARS = 6000;

/**
 * 读群史。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {number} [recentEvents]
 * @returns {{found:boolean, groupId:string, text:string, eventCount:number, recentEvents:Array<object>, truncated:boolean, note?:string}}
 */
export function readChronicle(deps, groupId, recentEvents) {
  const gid = assertId(groupId, 'group_id');
  const dir = join(readDir(deps, 'chronicle'), 'group_' + gid);
  const mdFile = join(dir, 'chronicle.md');
  const hasMd = isFile(mdFile);

  const parsed = readJsonl(join(dir, 'events.jsonl'));
  const events = parsed.items.filter((x) => x && typeof x === 'object');
  const want = Math.min(Math.max(Number(recentEvents) || 5, 1), 20);
  const recent = events.slice(-want).reverse().map((e) => ({
    date: String(e.date || ''),
    msgCount: Number(e.msgCount) || 0,
    ...(Number.isFinite(Number(e.score)) ? { score: Number(e.score) } : {}),
    ...(Array.isArray(e.participants) ? { participants: e.participants.length } : {}),
  }));

  if (!hasMd && events.length === 0) {
    return { found: false, groupId: gid, text: '', eventCount: 0, recentEvents: [], truncated: false, note: '没有群史目录' };
  }

  const raw = hasMd ? readText(mdFile, '').trim() : '';
  const truncated = raw.length > MAX_CHARS;
  return {
    found: true,
    groupId: gid,
    text: truncated ? raw.slice(0, MAX_CHARS) : raw,
    eventCount: events.length,
    recentEvents: recent,
    truncated,
  };
}

/**
 * 群史目录（写路径恒为新路径）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function chronicleDir(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  return join(kindPath(deps.paths, deps.registry, 'chronicle'), 'group_' + gid);
}

/**
 * 读全部事件（原始）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Array<object>}
 */
export function readEvents(deps, groupId) {
  const parsed = readJsonl(join(chronicleDir(deps, groupId), 'events.jsonl'));
  return parsed.items.filter((x) => x && typeof x === 'object');
}

/**
 * 追加事件（一行一条，不去重；调用方保证 id 唯一）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {Array<object>} events
 * @returns {{ok:boolean, written:number, error?:string}}
 */
export function appendEvents(deps, groupId, events) {
  const list = Array.isArray(events) ? events : [];
  if (!list.length) return { ok: true, written: 0 };
  const dir = chronicleDir(deps, groupId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'events.jsonl');
  let written = 0;
  for (const e of list) {
    const r = appendLine(file, JSON.stringify(e));
    if (!r.ok) return { ok: false, written, error: r.error };
    written += 1;
  }
  return { ok: true, written };
}

/**
 * 写群史叙述（原子写；**调用方负责不要用空串覆盖**）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} text
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeChronicle(deps, groupId, text) {
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: '空正文拒绝写入' };
  const dir = chronicleDir(deps, groupId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'chronicle.md');
  const w = writeTextAtomic(file, body + '\n');
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}
