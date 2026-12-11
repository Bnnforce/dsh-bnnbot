/**
 * admin/logs — 日志查看（面板「诊断 › 日志」）
 *
 * 只读、只允许 logs 目录内的文件，最多看尾部 500 行。
 *
 * @module dsh-bnnbot/admin/logs
 */

import { join, normalize } from 'node:path';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { readText } from '../data/io/read.js';

const MAX_LINES = 500;

/** 递归列日志文件（最多 2 层，只认 .log/.jsonl/.txt）。 */
function walk(dir, base, depth, out) {
  let items;
  try { items = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    if (it.name.startsWith('.')) continue;
    const rel = base ? base + '/' + it.name : it.name;
    if (it.isDirectory()) {
      if (depth < 2) walk(join(dir, it.name), rel, depth + 1, out);
      continue;
    }
    if (!/\.(log|jsonl|txt)$/i.test(it.name)) continue;
    try {
      const st = statSync(join(dir, it.name));
      out.push({ name: rel, bytes: st.size, updatedAt: st.mtimeMs });
    } catch { /* 跳过 */ }
  }
  return out;
}

/**
 * 列日志。
 *
 * @param {{paths:object}} deps
 * @returns {{ok:boolean, dir:string, items:Array<object>}}
 */
export function listLogs(deps) {
  const dir = String((deps.paths && deps.paths.logs) || '');
  if (!dir || !existsSync(dir)) return { ok: true, dir, items: [] };
  const items = walk(dir, '', 0, []).sort((a, b) => b.updatedAt - a.updatedAt);
  return { ok: true, dir, items };
}

/**
 * 读日志尾部。
 *
 * @param {{paths:object}} deps
 * @param {string} name 相对 logs 的路径
 * @param {number} [lines]
 * @returns {{ok:boolean, error?:string, text?:string, truncated?:boolean, total?:number}}
 */
export function readLog(deps, name, lines) {
  const dir = String((deps.paths && deps.paths.logs) || '');
  if (!dir) return { ok: false, error: '没有日志目录' };
  const rel = String(name || '').trim();
  if (!rel) return { ok: false, error: '缺 name' };
  if (rel.startsWith('/')) return { ok: false, error: '必须是相对路径' };
  const norm = normalize(rel);
  if (norm.split(/[\\/]/).includes('..')) return { ok: false, error: '不能包含 ..' };
  const file = join(dir, norm);
  if (!existsSync(file)) return { ok: false, error: '日志不存在：' + rel };
  const st = statSync(file);
  if (st.isDirectory()) return { ok: false, error: '这是目录' };
  const limit = Math.min(MAX_LINES, Math.max(1, Number(lines) || 200));
  const text = readText(file, '');
  const all = String(text).split('\n');
  const tail = all.slice(-limit - 1).join('\n');
  return { ok: true, text: tail, truncated: all.length > limit, total: all.length };
}
