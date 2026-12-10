/**
 * registry.js — 数据注册表消费者
 *
 * 注册表 `{userData}/_registry.json` 是数据路径的唯一真相源。
 * 代码只按 kind 名取路径，**任何地方都不许再拼 data 子路径**。
 *
 * 本模块只读注册表，负责：
 *   · 加载与轻量校验（不合法就报错，不猜）
 *   · kind → 绝对路径
 *   · legacy 回退路径解析（迁移期双读用）
 *   · 分类统计（给面板/工具用）
 *
 * @module dsh-bnnbot/data/registry
 */

import { join } from 'node:path';
import { readJson, isDir, isFile, dirSize, sizeOf } from './io/read.js';
import { statSync, readdirSync } from 'node:fs';

/** 注册表的段名（顺序固定，面板按这个顺序展示）。 */
export const SECTIONS = Object.freeze(['kinds', 'configs', 'states', 'logs', 'caches', 'archive']);

/** 只有 kinds / archive 是目录，其余段是文件。 */
export const DIR_SECTIONS = Object.freeze(['kinds', 'archive']);

/** legacy token → paths key。 */
export const TOKEN_TO_PATH_KEY = Object.freeze({
  bot: 'bot',
  persona: 'persona',
  ext: 'extData',
  personaData: 'personaData',
  qqbot: 'qqbotData',
  workspace: 'workspace',
  userData: 'userData',
});

/**
 * 加载注册表。
 *
 * @param {{registry:string}} paths
 * @returns {{ok:boolean, registry:object|null, error?:string}}
 */
export function loadRegistry(paths) {
  const raw = readJson(paths.registry, null);
  if (!raw || typeof raw !== 'object') {
    return { ok: false, registry: null, error: '注册表缺失或不是合法 JSON：' + paths.registry };
  }
  if (raw.version !== 1) {
    return { ok: false, registry: null, error: '注册表 version 不支持：' + String(raw.version) };
  }
  return { ok: true, registry: raw };
}

/**
 * 注册表里所有条目，扁平化。
 *
 * @param {object} registry
 * @returns {Array<{section:string,id:string,entry:object}>}
 */
export function listEntries(registry) {
  const out = [];
  for (const section of SECTIONS) {
    const box = registry[section];
    if (!box || typeof box !== 'object') continue;
    for (const id of Object.keys(box)) {
      const entry = box[id];
      if (entry && typeof entry === 'object') out.push({ section, id, entry });
    }
  }
  return out;
}

/**
 * 根据段名找条目。
 *
 * @param {object} registry
 * @param {string} section
 * @param {string} id
 * @returns {object|null}
 */
export function getEntry(registry, section, id) {
  const box = registry && registry[section];
  if (!box || typeof box !== 'object') return null;
  const entry = box[id];
  return entry && typeof entry === 'object' ? entry : null;
}

/**
 * entry.path（相对 userData）→ 绝对路径。
 *
 * @param {{userData:string}} paths
 * @param {object} entry
 * @returns {string|null}
 */
export function entryPath(paths, entry) {
  const rel = String((entry && entry.path) || '').trim();
  if (!rel) return null;
  if (rel.startsWith('/') || rel.includes('..')) return null;
  return join(paths.userData, rel.replace(/^\/+/, ''));
}

/**
 * kind → 绝对路径。kind 不存在时抛错（拼错名字必须炸，不能静默写错地方）。
 *
 * @param {{userData:string}} paths
 * @param {object} registry
 * @param {string} kindId
 * @returns {string}
 */
export function kindPath(paths, registry, kindId) {
  const entry = getEntry(registry, 'kinds', kindId);
  if (!entry) throw new Error('注册表里没有这个 kind：' + kindId);
  const abs = entryPath(paths, entry);
  if (!abs) throw new Error('kind 的 path 不合法：' + kindId + ' → ' + String(entry.path));
  return abs;
}

/**
 * 任意段（states / configs / logs / caches）里某个条目 → 读写路径。
 *
 * kinds 是目录，其它段是单个文件；这个 helper 只服务文件型条目。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} section
 * @param {string} id
 * @param {{forWrite?:boolean}} [opts]
 * @returns {{read:string|null, write:string|null}}
 */
export function fileEntryOf(deps, section, id, opts = {}) {
  const entry = getEntry(deps.registry, section, id);
  if (!entry) return { read: null, write: null };
  const write = entryPath(deps.paths, entry);
  const prefer = opts.prefer || preferOf(deps);
  const hit = opts.forWrite ? { path: write } : resolveReadPath(deps.paths, entry, { prefer });
  return { read: hit.path || write, write };
}

/**
 * kind → 实际读取目录（迁移期旧路径优先）。
 *
 * 读用这个，写用 kindPath —— 写永远只写新路径，读要跟着当前真写者走。
 *
 * @param {Record<string,string>} paths
 * @param {object} registry
 * @param {string} kindId
 * @param {{prefer?:'new'|'legacy'}} [opts]
 * @returns {{path:string, source:'new'|'legacy'|null, stale?:boolean}}
 */
/**
 * 从 deps 里取读偏好（config.readPrefer，默认 legacy）。
 *
 * @param {object} deps
 * @returns {'new'|'legacy'}
 */
export function preferOf(deps) {
  const p = deps && deps.config && deps.config.readPrefer;
  return p === 'new' ? 'new' : 'legacy';
}

export function kindDir(paths, registry, kindId, opts = {}) {
  const entry = getEntry(registry, 'kinds', kindId);
  if (!entry) throw new Error('注册表里没有这个 kind：' + kindId);
  const hit = resolveReadPath(paths, entry, opts);
  const fallback = entryPath(paths, entry);
  const finalPath = hit.path || fallback;
  if (!finalPath) throw new Error('kind 的 path 不合法：' + kindId + ' → ' + String(entry.path));
  return { path: finalPath, source: hit.source, ...(hit.stale ? { stale: true } : {}) };
}

/**
 * kind → 实际读取目录，读偏好取自 deps.config.readPrefer。
 *
 * 所有读用这个；写仍用 kindPath（永远只写新路径）。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {string} kindId
 * @returns {string}
 */
export function readDir(deps, kindId) {
  return kindDir(deps.paths, deps.registry, kindId, { prefer: preferOf(deps) }).path;
}

/**
 * 解析 legacy 引用（`ext:foo/bar.json` 形式）。
 *
 * @param {Record<string,string>} paths
 * @param {string} ref
 * @returns {string|null} 解析不出来返回 null
 */
export function resolveLegacy(paths, ref) {
  const s = String(ref || '').trim();
  if (!s) return null;
  const i = s.indexOf(':');
  if (i <= 0) return null;
  const key = TOKEN_TO_PATH_KEY[s.slice(0, i)];
  if (!key) return null;
  const base = paths[key];
  if (!base) return null;
  const rel = s.slice(i + 1).replace(/^\/+/, '');
  if (rel.includes('..')) return null;
  return join(base, rel);
}

/**
 * 默认读优先级：**新路径优先**（2026-12-10 cutover 之后）。
 *
 * 历史：迁移期原本是「旧路径优先」，因为旧代码还在写旧路径，读新会读到快照。
 * 2026-12-10 扩展包切到注册表写入（旧位置自迁移后无写入），两端对齐，
 * 默认改为读新。回滚时把 `prefer` 传 'legacy'。
 */
export const DEFAULT_READ_PREFER = 'new';

/**
 * 读一条数据（双读）。
 *
 * @param {Record<string,string>} paths
 * @param {object} entry
 * @param {{prefer?:'new'|'legacy'}} [opts]
 * @returns {{path:string|null, source:'new'|'legacy'|null, stale?:boolean}}
 */
export function resolveReadPath(paths, entry, opts = {}) {
  const prefer = opts.prefer || DEFAULT_READ_PREFER;
  const fresh = entryPath(paths, entry);
  const hasFresh = Boolean(fresh) && (isFile(fresh) || isDir(fresh));
  const legacy = resolveLegacy(paths, entry.legacy);
  const hasLegacy = Boolean(legacy) && (isFile(legacy) || isDir(legacy));

  // 新路径比旧路径旧 = 新树已落后（旧写者还在写）。判断不了就当作不落后。
  const newer = hasFresh && hasLegacy ? freshNewerThan(fresh, legacy) : null;
  const staleFlag = newer === false ? { stale: true } : {};

  if (prefer === 'legacy') {
    if (hasLegacy) return { path: legacy, source: 'legacy', ...staleFlag };
    if (hasFresh) return { path: fresh, source: 'new' };
    return { path: fresh, source: null };
  }

  if (hasFresh) return { path: fresh, source: 'new', ...staleFlag };
  if (hasLegacy) return { path: legacy, source: 'legacy' };
  return { path: fresh, source: null };
}

/**
 * 新路径是否比旧路径更新（用于提示「旧路径还在写，新树已落后」）。
 *
 * @param {string} fresh
 * @param {string} legacy
 * @returns {boolean|null} 判断不了返回 null
 */
export function freshNewerThan(fresh, legacy) {
  try {
    const a = newestMtime(fresh);
    const b = newestMtime(legacy);
    if (a === null || b === null) return null;
    return a > b;
  } catch {
    return null;
  }
}

/**
 * 目录树里最新的 mtime（毫秒）；文件直接用自身。
 *
 * 目录只看内容，不看目录自己的 mtime —— 新建目录的 mtime 是「刚刚」，
 * 会把里面旧文件的更新时间盖掉（2026-12-10 实测踩过）。
 */
function newestMtime(target, depth) {
  const d = depth || 0;
  if (d > 12) return null;
  try {
    const st = statSync(target);
    if (st.isFile()) return st.mtimeMs;
    let newest = null;
    for (const name of readdirSync(target)) {
      const sub = newestMtime(join(target, name), d + 1);
      if (sub !== null && (newest === null || sub > newest)) newest = sub;
    }
    return newest;
  } catch {
    return null;
  }
}

/**
 * 分类统计：每段有几种、落地几个、占多大。
 *
 * @param {Record<string,string>} paths
 * @param {object} registry
 * @returns {Record<string,{declared:number,present:number,bytes:number}>}
 */
export function stats(paths, registry) {
  const out = {};
  for (const section of SECTIONS) {
    let declared = 0;
    let present = 0;
    let bytes = 0;
    const box = registry[section];
    if (box && typeof box === 'object') {
      for (const id of Object.keys(box)) {
        declared += 1;
        const abs = entryPath(paths, box[id]);
        if (!abs) continue;
        if (isDir(abs)) { present += 1; bytes += dirSize(abs); }
        else if (isFile(abs)) { present += 1; bytes += sizeOf(abs); }
      }
    }
    out[section] = { declared, present, bytes };
  }
  return out;
}
