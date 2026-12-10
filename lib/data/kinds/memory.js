/**
 * kinds/memory.js — 群记忆（读 + 追加）
 *
 * 形状：
 *   content/memory/groups/<gid>/entities/groups/<群名>.md   群综合卡
 *   content/memory/groups/<gid>/entities/people/<名字>.md   成员卡
 *
 * 写规则：**只追加**，带日期前缀；覆盖式编辑不做成接口。
 *
 * @module dsh-bnnbot/data/kinds/memory
 */

import { join, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readText, listFiles } from '../io/read.js';
import { writeTextAtomic } from '../io/write.js';
import { withLock } from '../io/lock.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

const MAX_CHARS = 6000;
const MAX_LINE = 500;

/** 今天的 YYYY-MM-DD（本地时区）。 */
export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/**
 * 读群综合卡。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {number} [maxChars]
 * @returns {{found:boolean, groupId:string, text:string, peopleCount:number, truncated:boolean, note?:string}}
 */
export function readMemory(deps, groupId, maxChars) {
  const gid = assertId(groupId, 'group_id');
  const root = join(readDir(deps, 'memory'), 'groups', gid);
  const groupDir = join(root, 'entities', 'groups');
  const peopleDir = join(root, 'entities', 'people');
  const cards = listFiles(groupDir).filter((f) => f.endsWith('.md'));

  if (cards.length === 0) {
    return { found: false, groupId: gid, text: '', peopleCount: 0, truncated: false, note: '没有群综合卡' };
  }

  const limit = Math.min(Math.max(Number(maxChars) || 3000, 200), MAX_CHARS);
  let text = '';
  for (const file of cards) {
    const part = readText(join(groupDir, file), '').trim();
    if (part) text += (text ? '\n\n' : '') + part;
  }
  const truncated = text.length > limit;
  return {
    found: true,
    groupId: gid,
    text: truncated ? text.slice(0, limit) : text,
    peopleCount: listFiles(peopleDir).filter((f) => f.endsWith('.md')).length,
    truncated,
  };
}

/**
 * 把多行文本压成一条记忆行。
 *
 * @param {string} raw
 * @returns {string}
 */
export function toMemoryLine(raw) {
  const one = String(raw || '').replace(/\s*\r?\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > MAX_LINE ? one.slice(0, MAX_LINE) : one;
}

/**
 * 往群综合卡末尾追加一条（写新路径，绝不写 legacy）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} line 已经过 toMemoryLine 的一行
 * @returns {Promise<{ok:boolean, file:string, line:string, totalLines:number, error?:string}>}
 */
export async function appendMemory(deps, groupId, line) {
  const gid = assertId(groupId, 'group_id');
  const root = join(kindPath(deps.paths, deps.registry, 'memory'), 'groups', gid);
  const groupDir = join(root, 'entities', 'groups');
  const cards = listFiles(groupDir).filter((f) => f.endsWith('.md'));
  const file = cards.length > 0 ? join(groupDir, cards[0]) : join(groupDir, gid + '.md');
  const entry = today() + ' ' + line;

  try {
    // 目录先建：锁文件建在同目录
    mkdirSync(dirname(file), { recursive: true });
    if (cards.length === 0) {
      writeTextAtomic(file, '# 群-' + gid + '\n\n## Current\n');
    }
    const result = await withLock(file, async () => {
      const before = readText(file, '');
      const next = before.replace(/\s*$/, '') + '\n- ' + entry + '\n';
      const w = writeTextAtomic(file, next);
      if (!w.ok) throw new Error(w.error || '写入失败');
      return { next };
    });
    return { ok: true, file, line: entry, totalLines: result.next.split('\n').filter(Boolean).length };
  } catch (e) {
    return { ok: false, file, line: entry, totalLines: 0, error: e instanceof Error ? e.message : String(e) };
  }
}
