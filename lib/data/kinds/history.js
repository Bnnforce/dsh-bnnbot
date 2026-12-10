/**
 * kinds/history.js — 消息存档（只读）
 *
 * 形状：content/history/group_<gid>/<YYYY-MM-DD>.jsonl
 *   每行 {"id","s":"发送者","n":"昵称","t":毫秒,"k":"text|image|…","x":"内容"}
 *
 * `x` 可能是占位文案（上游不给原文），模块如实返回，不猜。
 *
 * @module dsh-bnnbot/data/kinds/history
 */

import { join } from 'node:path';
import { readJsonl, listFiles, isFile } from '../io/read.js';
import { readDir } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ITEMS = 60;
const MAX_TEXT = 200;

/** 时间戳 → HH:MM（本地）。 */
function hhmm(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/**
 * 列某群有存档的日期。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string[]}
 */
export function listHistoryDays(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const dir = join(readDir(deps, 'history'), 'group_' + gid);
  return listFiles(dir)
    .filter((f) => f.endsWith('.jsonl') && DATE_RE.test(f.replace(/\.jsonl$/, '')))
    .map((f) => f.replace(/\.jsonl$/, ''))
    .sort();
}

/**
 * 读某天存档，可按关键词过滤。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} date
 * @param {{keyword?:string, limit?:number}} [opts]
 * @returns {{found:boolean, groupId:string, date:string, total:number, matched:number, items:Array<object>, note?:string}}
 */
/**
 * 读某天的**原始行**（保留 s/n/t/k/x，不裁剪）。
 *
 * 给需要发送者 id 的调用方用（小传、黑话挖掘、统计）；
 * 展示型读用 readHistory（它只返回 name/text 这类安全字段）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} date
 * @returns {{rows:Array<object>, skipped:number, exists:boolean}}
 */
export function readHistoryRows(deps, groupId, date) {
  const gid = assertId(groupId, 'group_id');
  const day = String(date || '').trim();
  if (!DATE_RE.test(day)) throw new Error('date 必须是 YYYY-MM-DD');
  const file = join(readDir(deps, 'history'), 'group_' + gid, day + '.jsonl');
  if (!isFile(file)) return { rows: [], skipped: 0, exists: false };
  const parsed = readJsonl(file);
  return {
    rows: parsed.items.filter((x) => x && typeof x === 'object'),
    skipped: parsed.skipped || 0,
    exists: true,
  };
}

export function readHistory(deps, groupId, date, opts = {}) {
  const gid = assertId(groupId, 'group_id');
  const day = String(date || '').trim();
  if (!DATE_RE.test(day)) throw new Error('date 必须是 YYYY-MM-DD');

  const days = listHistoryDays(deps, gid);
  if (!days.includes(day)) {
    return {
      found: false, groupId: gid, date: day, total: 0, matched: 0, items: [],
      note: days.length ? '这天没存档；最近可查：' + days.slice(-3).join('、') : '这个群没有任何存档',
    };
  }

  const raw = readHistoryRows(deps, groupId, day);
  const all = raw.rows;
  const parsed = { skipped: raw.skipped };
  const kw = String(opts.keyword || '').trim();
  const hit = kw ? all.filter((m) => String(m.x || '').includes(kw) || String(m.n || '').includes(kw)) : all;
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), MAX_ITEMS);
  const items = hit.slice(0, limit).map((m) => {
    const text = String(m.x || '');
    return {
      time: hhmm(m.t),
      name: String(m.n || String(m.s || '').slice(0, 8)),
      kind: String(m.k || ''),
      text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
    };
  });

  return {
    found: true, groupId: gid, date: day,
    total: all.length, matched: hit.length, items,
    ...(parsed.skipped ? { note: '跳过 ' + parsed.skipped + ' 行坏数据' } : {}),
    ...(hit.length > items.length && !parsed.skipped ? { note: '只列前 ' + items.length + ' 条' } : {}),
  };
}
