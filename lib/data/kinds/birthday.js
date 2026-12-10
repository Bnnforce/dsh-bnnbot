/**
 * kinds/birthday.js — 生日档的读写（一个 kind 一个模块）
 *
 * 磁盘形状：
 *   content/birthday/<group_id>/<MM-DD-名字>.md
 * 文件名即索引；正文是给人看的 markdown。
 *
 * 约定：
 *   · 加一条 = 写一个新文件（文件名冲突就报错，不覆盖）
 *   · 删一条 = **移到 archive/bak/birthday/**，不真删
 *   · 所有写操作走原子写 + 文件锁
 *
 * @module dsh-bnnbot/data/kinds/birthday
 */

import { join } from 'node:path';
import { mkdirSync, existsSync, renameSync } from 'node:fs';
import { readText, listFiles } from '../io/read.js';
import { writeTextAtomic } from '../io/write.js';
import { withLock } from '../io/lock.js';
import { readDir, kindPath } from '../registry.js';
import { assertId, assertText, assertNumber } from '../../shared/valid.js';

const FILE_RE = /^(\d{2})-(\d{2})-(.+)\.md$/;

/**
 * 读某个群的生日档。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Array<{month:number, day:number, mmdd:string, name:string, file:string}>}
 */
export function listBirthdays(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const dir = join(readDir(deps, 'birthday'), gid);
  const out = [];
  for (const file of listFiles(dir)) {
    const m = FILE_RE.exec(file);
    if (!m) continue;
    out.push({
      month: Number(m[1]),
      day: Number(m[2]),
      mmdd: m[1] + '-' + m[2],
      name: m[3],
      file,
    });
  }
  out.sort((a, b) => (a.month - b.month) || (a.day - b.day) || a.name.localeCompare(b.name));
  return out;
}

/**
 * 从正文里捞 openid（`- openid：XXX`）。
 *
 * @param {string} text
 * @returns {string} 没有返回空串
 */
export function pickOpenid(text) {
  const m = /openid[：:]\s*([A-Za-z0-9]{16,64})/.exec(String(text || ''));
  return m ? m[1] : '';
}

/**
 * 列表 + 每条带上正文里的 openid。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Array<{month:number, day:number, mmdd:string, name:string, file:string, openid:string}>}
 */
export function listBirthdaysDetailed(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const dir = join(readDir(deps, 'birthday'), gid);
  return listBirthdays(deps, groupId).map((x) => ({
    ...x,
    openid: pickOpenid(readText(join(dir, x.file), '')),
  }));
}

/**
 * 生成一条生日记录的文件名。
 *
 * @param {number} month
 * @param {number} day
 * @param {string} name
 * @returns {string}
 */
export function birthdayFileName(month, day, name) {
  const mm = String(assertNumber(month, 'month', 1, 12)).padStart(2, '0');
  const dd = String(assertNumber(day, 'day', 1, 31)).padStart(2, '0');
  const safe = String(name || '').trim();
  if (!safe) throw new Error('名字不能为空');
  if (/[\\/:*?"<>|\n\r]/.test(safe)) throw new Error('名字里不能有路径分隔符或控制字符：' + safe);
  if (safe.length > 40) throw new Error('名字太长（>40）');
  return mm + '-' + dd + '-' + safe + '.md';
}

/**
 * 生日正文模板。
 *
 * @param {{groupId:string, name:string, month:number, day:number, openid?:string, note?:string, by?:string}} input
 * @returns {string}
 */
export function birthdayTemplate(input) {
  const lines = [
    '# 生日-' + input.name,
    '',
    '## Current',
    '- 生日：每年 ' + input.month + ' 月 ' + input.day + ' 日。',
    '- 人物：' + input.name + '。',
    '- openid：' + (input.openid || '未记录') + '。',
    '- 群：' + input.groupId + '。',
  ];
  if (input.note) lines.push('- 说明：' + input.note);
  lines.push('- 来源：' + (input.by || '文件写入') + '。');
  lines.push('', '## History', '', '## Related', '');
  return lines.join('\n');
}

/**
 * 加一条生日。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {{groupId:string, name:string, month:number, day:number, openid?:string, note?:string, by?:string}} input
 * @returns {Promise<{ok:boolean, file?:string, line?:string, error?:string}>}
 */
export async function addBirthday(deps, input) {
  try {
    const groupId = assertId(input.groupId, 'group_id');
    const name = assertText(input.name, 'name', 40).trim();
    const month = assertNumber(input.month, 'month', 1, 12);
    const day = assertNumber(input.day, 'day', 1, 31);
    const file = birthdayFileName(month, day, name);
    const dir = join(kindPath(deps.paths, deps.registry, 'birthday'), groupId);
    const abs = join(dir, file);

    if (existsSync(abs)) {
      return { ok: false, error: '已经有一条同一天同名的记录：' + file + '（不覆盖）' };
    }

    // 目录必须先存在：锁文件就建在这个目录里，否则 openSync 直接 ENOENT
    mkdirSync(dir, { recursive: true });

    return await withLock(abs, async () => {
      const text = birthdayTemplate({
        groupId, name, month, day,
        openid: input.openid ? assertId(input.openid, 'openid') : '',
        note: input.note ? assertText(input.note, 'note', 120) : '',
        by: input.by || '文件写入',
      });
      const w = writeTextAtomic(abs, text);
      if (!w.ok) return { ok: false, error: w.error || '写入失败' };
      return { ok: true, file: abs, line: String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0') + ' ' + name };
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 删一条生日（移到归档，不真删）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{groupId:string, fileName:string}} input
 * @returns {Promise<{ok:boolean, archivedTo?:string, error?:string}>}
 */
export async function removeBirthday(deps, input) {
  try {
    const groupId = assertId(input.groupId, 'group_id');
    const fileName = String(input.fileName || '').trim();
    if (!FILE_RE.test(fileName)) throw new Error('文件名不合法：' + fileName);

    const dir = join(kindPath(deps.paths, deps.registry, 'birthday'), groupId);
    const abs = join(dir, fileName);
    if (!existsSync(abs)) return { ok: false, error: '没有这个文件：' + fileName };

    const bakDir = join(deps.paths.userData, 'archive', 'bak', 'birthday', groupId);
    return await withLock(abs, async () => {
      mkdirSync(bakDir, { recursive: true });
      const bak = join(bakDir, Date.now() + '-' + fileName);
      renameSync(abs, bak);
      return { ok: true, archivedTo: bak };
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 读一条生日正文（给工具展示用）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} fileName
 * @returns {{ok:boolean, text?:string, error?:string}}
 */
export function readBirthday(deps, groupId, fileName) {
  try {
    const gid = assertId(groupId, 'group_id');
    if (!FILE_RE.test(String(fileName || ''))) throw new Error('文件名不合法');
    const abs = join(readDir(deps, 'birthday'), gid, fileName);
    if (!existsSync(abs)) return { ok: false, error: '没有这个文件' };
    return { ok: true, text: readText(abs, '') };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
