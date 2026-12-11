/**
 * modules/install — 官方模块铺设 + zip 安装
 *
 * installOfficial：把随包发布的 modules/official/* 铺到 {工作区}/Bot/modules/
 *                  首次安装默认启用（官方模块可信），已存在不覆盖（尊重用户改动）
 * installZip：从 zip 安装外部模块（默认停用）
 *
 * @module dsh-bnnbot/modules/install
 */

import { join, dirname, basename } from 'node:path';
import { existsSync, mkdirSync, readdirSync, statSync, readFileSync, cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractZip, listZip } from './zip.js';
import { writeTextAtomic } from '../data/io/write.js';
import { parseProp, validateMeta } from './scan.js';
import { readState, setEnabled } from './state.js';

/** 包内官方模块目录。 */
export function officialDir() {
  return join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'modules', 'official');
}

/**
 * 铺官方模块。
 *
 * @param {{paths:object, logger?:object}} deps
 * @param {{force?:boolean, enable?:boolean}} [opts]
 * @returns {{ok:boolean, copied:Array<string>, skipped:Array<string>, error?:string}}
 */
export function installOfficial(deps, opts = {}) {
  const src = officialDir();
  const dstRoot = deps.paths.modulesRoot;
  if (!existsSync(src)) return { ok: true, copied: [], skipped: [], note: '包内没有官方模块' };
  try { mkdirSync(dstRoot, { recursive: true }); } catch (e) {
    return { ok: false, copied: [], skipped: [], error: '建模块目录失败：' + (e instanceof Error ? e.message : String(e)) };
  }
  const copied = [];
  const skipped = [];
  let names;
  try { names = readdirSync(src); } catch (e) {
    return { ok: false, copied, skipped, error: '读官方模块失败：' + (e instanceof Error ? e.message : String(e)) };
  }
  const firstInstall = existsSync(dstRoot) && readdirSync(dstRoot).filter((n) => !n.startsWith('.')).length === 0;
  for (const name of names) {
    const from = join(src, name);
    try { if (!statSync(from).isDirectory()) continue; } catch { continue; }
    const to = join(dstRoot, name);
    if (existsSync(to) && opts.force !== true) { skipped.push(name); continue; }
    try {
      cpSync(from, to, { recursive: true, force: true });
      copied.push(name);
    } catch (e) {
      return { ok: false, copied, skipped, error: '复制失败 ' + name + '：' + (e instanceof Error ? e.message : String(e)) };
    }
  }
  // 首次安装：官方模块默认启用
  if (opts.enable !== false && (firstInstall || opts.force === true)) {
    for (const name of copied) {
      try {
        const prop = parseProp(readFileSync(join(dstRoot, name, 'module.prop'), 'utf8'));
        if (prop.id) setEnabled(deps, prop.id, true);
      } catch { /* 单个失败忽略 */ }
    }
  }
  return { ok: true, copied, skipped, firstInstall };
}

/**
 * 从 zip 安装模块（默认停用）。
 *
 * @param {{paths:object, logger?:object}} deps
 * @param {Buffer} buf
 * @param {{enable?:boolean}} [opts]
 * @returns {{ok:boolean, id?:string, files?:number, error?:string}}
 */
export function installZip(deps, buf, opts = {}) {
  const listed = listZip(buf);
  if (!listed.ok) return { ok: false, error: listed.error };
  const tmpRoot = join(deps.paths.modulesRoot, '.tmp-install-' + Date.now());
  try {
    mkdirSync(tmpRoot, { recursive: true });
    const ex = extractZip(buf, tmpRoot);
    if (!ex.ok) { rmSync(tmpRoot, { recursive: true, force: true }); return { ok: false, error: ex.error }; }
    // zip 可能带一层根目录
    let base = tmpRoot;
    const top = readdirSync(tmpRoot).filter((n) => !n.startsWith('.'));
    if (top.length === 1 && statSync(join(tmpRoot, top[0])).isDirectory()) base = join(tmpRoot, top[0]);
    const propFile = join(base, 'module.prop');
    if (!existsSync(propFile)) { rmSync(tmpRoot, { recursive: true, force: true }); return { ok: false, error: '包里没有 module.prop' }; }
    const meta = parseProp(readFileSync(propFile, 'utf8'));
    const builtin = (deps.registry && deps.registry.kinds) ? [] : [];
    const v = validateMeta(meta, { existingIds: new Set(builtin) });
    if (!v.ok) { rmSync(tmpRoot, { recursive: true, force: true }); return { ok: false, error: v.error }; }
    if (!existsSync(join(base, 'index.mjs'))) { rmSync(tmpRoot, { recursive: true, force: true }); return { ok: false, error: '包里没有 index.mjs' }; }
    const dest = join(deps.paths.modulesRoot, String(meta.id));
    if (existsSync(dest)) { rmSync(tmpRoot, { recursive: true, force: true }); return { ok: false, error: '同 id 模块已存在：' + meta.id }; }
    cpSync(base, dest, { recursive: true, force: true });
    writeTextAtomic(join(dest, 'install.json'), JSON.stringify({ installedAt: new Date().toISOString(), from: 'zip' }, null, 2) + '\n');
    if (opts.enable === true) setEnabled(deps, String(meta.id), true);
    rmSync(tmpRoot, { recursive: true, force: true });
    return { ok: true, id: String(meta.id), files: ex.files };
  } catch (e) {
    try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 卸载模块（移到 archive/modules-trash，可恢复）。
 *
 * @param {{paths:object}} deps
 * @param {string} id
 * @returns {{ok:boolean, trash?:string, error?:string}}
 */
export function uninstallModule(deps, id) {
  const dest = join(deps.paths.modulesRoot, String(id));
  if (!existsSync(dest)) return { ok: false, error: '模块不存在：' + id };
  const trash = join(deps.paths.archive, 'modules-trash', new Date().toISOString().replace(/[:.]/g, '-'), String(id));
  try {
    mkdirSync(dirname(trash), { recursive: true });
    cpSync(dest, trash, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
    setEnabled(deps, String(id), false);
    return { ok: true, trash };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
