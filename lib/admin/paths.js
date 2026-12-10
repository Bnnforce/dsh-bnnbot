/**
 * admin/paths — 注册表路径管理（面板"路径管理"）
 *
 * 能做的事（都是**注册表驱动**，改完立即生效，不用重启）：
 *   · list()      列出可调的路径条目（section/id/path/是否存在）
 *   · setPath()   改某条的 path（相对 userData，禁绝对/穿越；改前备份注册表）
 *   · resetPath() 用备份里的值恢复
 *   · check()     一致性：登记了但没落盘 / path 非法
 *
 * 为什么改注册表而不是改插件配置：注册表是数据路径的唯一真相源，
 * 插件每次读都现取；改配置要重启，改注册表立即生效。
 *
 * @module dsh-bnnbot/admin/paths
 */

import { join, dirname } from 'node:path';
import { existsSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { readJson } from '../data/io/read.js';
import { writeJsonAtomic } from '../data/io/write.js';

const SECTIONS = ['kinds', 'configs', 'states', 'logs', 'caches'];
const SECTION_LABEL = { kinds: '内容', configs: '配置', states: '状态', logs: '日志', caches: '缓存' };

/**
 * 路径合法性：必须相对、不含 ..、不以 / 开头。
 *
 * @param {string} p
 * @returns {{ok:boolean, error?:string}}
 */
export function validateRelPath(p) {
  const s = String(p || '').trim();
  if (!s) return { ok: false, error: '路径不能为空' };
  if (s.startsWith('/')) return { ok: false, error: '必须是相对路径（相对用户数据根）' };
  if (s.split('/').includes('..')) return { ok: false, error: '不能包含 ..' };
  if (/[\u0000-\u001f]/.test(s)) return { ok: false, error: '含非法字符' };
  return { ok: true };
}

/**
 * 列出可调路径。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{root:string, items:Array<object>}}
 */
export function listPaths(deps) {
  const root = deps.paths.userData;
  const items = [];
  for (const section of SECTIONS) {
    for (const [id, e] of Object.entries((deps.registry && deps.registry[section]) || {})) {
      const p = String((e && e.path) || '');
      const abs = p ? join(root, p) : '';
      items.push({
        section,
        sectionLabel: SECTION_LABEL[section],
        id,
        label: String((e && e.label) || id),
        path: p,
        exists: !!(abs && existsSync(abs)),
        legacy: e && e.legacy ? String(e.legacy) : '',
        writer: String((e && e.writer) || ''),
        entries: abs && existsSync(abs) ? countEntries(abs) : 0,
      });
    }
  }
  return { root, items };
}

/** 数一个路径下的条目（文件或子目录），最多数 5000。 */
function countEntries(abs) {
  try {
    const n = readdirSync(abs).length;
    return Math.min(n, 5000);
  } catch {
    return 0;
  }
}

/** 备份注册表到 archive/bak/registry-<ts>.json。 */
function backupRegistry(deps) {
  const src = join(deps.paths.userData, '_registry.json');
  const dir = join(deps.paths.userData, 'archive', 'bak', 'registry');
  mkdirSync(dir, { recursive: true });
  const dst = join(dir, 'registry-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  copyFileSync(src, dst);
  return dst;
}

/**
 * 改某条路径。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{section:string, id:string, path:string}} input
 * @returns {{ok:boolean, error?:string, backup?:string, item?:object}}
 */
export function setPath(deps, input) {
  const section = String(input.section || '');
  const id = String(input.id || '');
  if (!SECTIONS.includes(section)) return { ok: false, error: '未知分类：' + section };
  const box = deps.registry && deps.registry[section];
  if (!box || !box[id]) return { ok: false, error: '注册表里没有 ' + section + '.' + id };
  const v = validateRelPath(input.path);
  if (!v.ok) return { ok: false, error: v.error };

  const next = JSON.parse(JSON.stringify(deps.registry));
  const backup = backupRegistry(deps);
  next[section][id].path = String(input.path).trim();
  const w = writeJsonAtomic(join(deps.paths.userData, '_registry.json'), next);
  if (!w.ok) return { ok: false, error: '写注册表失败：' + (w.error || '未知') };
  // 同步内存中的注册表（插件后续读立即生效）
  deps.registry[section][id].path = next[section][id].path;
  const abs = join(deps.paths.userData, next[section][id].path);
  return { ok: true, backup, item: { section, id, path: next[section][id].path, exists: existsSync(abs) } };
}

/**
 * 一致性检查。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{ok:boolean, entries:number, missing:Array<object>, invalid:Array<object>}}
 */
export function checkPaths(deps) {
  const root = deps.paths.userData;
  const missing = [];
  const invalid = [];
  let entries = 0;
  for (const section of SECTIONS) {
    for (const [id, e] of Object.entries((deps.registry && deps.registry[section]) || {})) {
      entries += 1;
      const p = String((e && e.path) || '');
      const v = validateRelPath(p);
      if (!v.ok) { invalid.push({ section, id, path: p, error: v.error }); continue; }
      if (!existsSync(join(root, p))) missing.push({ section, id, path: p });
    }
  }
  return { ok: missing.length === 0 && invalid.length === 0, entries, missing, invalid };
}
