/**
 * modules/scan — 扫描模块目录
 *
 * 支持两种形态：
 *   · 目录模块  modules/<id>/module.prop + index.mjs
 *   · 单文件模块 modules/<id>.mjs（export const meta = {...}）
 *
 * 只做扫描与校验，不执行模块代码（执行在 loader）。
 *
 * @module dsh-bnnbot/modules/scan
 */

import { join } from 'node:path';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { readText } from '../data/io/read.js';

/** id 规则：小写字母开头，字母数字下划线连字符，2-40 字。 */
const ID_RE = /^[a-z][a-z0-9_-]{1,39}$/;

/** 支持的 apiVersion。 */
export const API_VERSION = 1;

/**
 * 解析 module.prop（ini 风格 key=value）。
 *
 * @param {string} text
 * @returns {Record<string,string>}
 */
export function parseProp(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

/**
 * 校验模块元数据。
 *
 * @param {object} meta
 * @param {{existingIds?:Set<string>}} [opts]
 * @returns {{ok:boolean, error?:string}}
 */
export function validateMeta(meta, opts = {}) {
  const id = String(meta.id || '');
  if (!ID_RE.test(id)) return { ok: false, error: 'id 不合法（小写字母开头，2-40 字符）' };
  if (!meta.name) return { ok: false, error: '缺 name' };
  const v = Number(meta.apiVersion) || 0;
  if (v !== API_VERSION) return { ok: false, error: 'apiVersion 不支持：' + meta.apiVersion + '（要求 ' + API_VERSION + '）' };
  if (opts.existingIds && opts.existingIds.has(id)) return { ok: false, error: 'id 与已有模块重复：' + id };
  return { ok: true };
}

/**
 * 扫描模块目录。
 *
 * @param {{paths:object}} deps
 * @param {{builtinIds?:string[]}} [opts]
 * @returns {{root:string, items:Array<object>, errors:Array<object>}}
 */
export function scanModules(deps, opts = {}) {
  const root = String(deps.paths.modulesRoot || '');
  const items = [];
  const errors = [];
  if (!root || !existsSync(root)) return { root, items, errors };

  let names;
  try { names = readdirSync(root); } catch (e) {
    return { root, items, errors: [{ path: root, error: '读不到模块目录：' + (e instanceof Error ? e.message : String(e)) }] };
  }

  const builtin = new Set(opts.builtinIds || []);
  const seen = new Set();

  for (const name of names) {
    if (name.startsWith('.') || name === 'README.md') continue;
    const full = join(root, name);
    let st;
    try { st = statSync(full); } catch { continue; }

    let meta = null;
    let entry = '';
    let form = '';

    if (st.isDirectory()) {
      const prop = join(full, 'module.prop');
      const idx = join(full, 'index.mjs');
      if (!existsSync(prop)) { errors.push({ path: full, error: '缺 module.prop' }); continue; }
      if (!existsSync(idx)) { errors.push({ path: full, error: '缺 index.mjs' }); continue; }
      const p = parseProp(readText(prop, ''));
      meta = { id: p.id, name: p.name, version: p.version || '0.0.0', author: p.author || '', description: p.description || '', apiVersion: p.apiVersion || '1' };
      entry = idx;
      form = 'dir';
    } else if (st.isFile() && name.endsWith('.mjs')) {
      meta = { id: name.replace(/\.mjs$/, ''), name: name.replace(/\.mjs$/, ''), version: '0.0.0', author: '', description: '单文件模块', apiVersion: '1' };
      entry = full;
      form = 'file';
    } else {
      continue;
    }

    if (seen.has(meta.id)) { errors.push({ path: full, error: 'id 重复：' + meta.id }); continue; }
    const v = validateMeta(meta, { existingIds: builtin });
    if (!v.ok) { errors.push({ path: full, error: v.error }); continue; }
    seen.add(meta.id);
    items.push({
      id: String(meta.id),
      name: String(meta.name),
      version: String(meta.version),
      author: String(meta.author),
      description: String(meta.description),
      apiVersion: Number(meta.apiVersion) || 1,
      form,
      path: full,
      entry,
      source: 'external',
    });
  }

  items.sort((a, b) => a.id.localeCompare(b.id));
  return { root, items, errors };
}
