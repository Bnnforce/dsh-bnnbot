/**
 * data/maintenance.js — 数据维护（保留期清理 + 统计）
 *
 * 为什么要有这一层：日志和缓存会一直长（现在日志已经 616K、缓存 30K），
 * 没人扫就会慢慢吃满 /sdcard。清理策略**写在注册表的 retentionDays**，
 * 代码只负责执行 —— 改年限不用改代码。
 *
 * 安全纪律：
 *   · 默认 **dry-run**（只报不改），要传 apply:true 才真动
 *   · 删不是真删：**移到** `archive/trash/<时间戳>/`，可恢复
 *   · 只碰注册表里标了 retentionDays 的条目；null 的一律不动
 *   · kind 的目录型条目按**文件 mtime** 判断，单文件条目按自身 mtime
 *
 * @module dsh-bnnbot/data/maintenance
 */

import { join, basename, dirname } from 'node:path';
import { mkdirSync, renameSync, readdirSync, statSync, existsSync } from 'node:fs';
import { entryPath } from './registry.js';
import { SECTIONS } from './registry.js';

const DAY_MS = 86400000;
/** 超过多少天算过期（没写 retentionDays 的条目不会被扫）。 */
export const TRASH_DIR = 'archive/trash';

/**
 * 收集所有「有保留期」的条目。
 *
 * @param {object} registry
 * @returns {Array<{section:string, id:string, entry:object, days:number}>}
 */
export function retentionTargets(registry) {
  const out = [];
  for (const section of SECTIONS) {
    const box = registry && registry[section];
    if (!box || typeof box !== 'object') continue;
    for (const id of Object.keys(box)) {
      const e = box[id] || {};
      const days = Number(e.retentionDays);
      if (Number.isFinite(days) && days > 0) out.push({ section, id, entry: e, days });
    }
  }
  return out;
}

/**
 * 扫一遍：哪些文件过期了、总共多大。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {number} [nowMs]
 * @returns {{ok:boolean, items:Array<object>, expiredFiles:number, expiredBytes:number, scanned:number, totalBytes:number}}
 */
export function scan(deps, nowMs) {
  const now = Number(nowMs) || Date.now();
  const rows = [];
  let expiredFiles = 0;
  let expiredBytes = 0;
  let scanned = 0;
  let totalBytes = 0;

  for (const t of retentionTargets(deps.registry)) {
    const abs = entryPath(deps.paths, t.entry);
    if (!abs || !existsSync(abs)) {
      rows.push({ section: t.section, id: t.id, days: t.days, files: 0, bytes: 0, expired: 0, expiredBytes: 0, exists: false });
      continue;
    }
    const cutoff = now - t.days * DAY_MS;
    let files = 0;
    let bytes = 0;
    let expFiles = 0;
    let expBytes = 0;

    const visit = (p) => {
      const st = statSync(p);
      if (st.isDirectory()) {
        for (const name of readdirSync(p)) visit(join(p, name));
        return;
      }
      files += 1;
      bytes += st.size;
      scanned += 1;
      totalBytes += st.size;
      if (st.mtimeMs < cutoff) {
        expFiles += 1;
        expBytes += st.size;
      }
    };

    try { visit(abs); } catch { /* 单个条目读不到就跳过 */ }
    expiredFiles += expFiles;
    expiredBytes += expBytes;
    rows.push({
      section: t.section, id: t.id, days: t.days,
      files, bytes, expired: expFiles, expiredBytes: expBytes, exists: true,
    });
  }

  return { ok: true, items: rows, expiredFiles, expiredBytes, scanned, totalBytes };
}

/**
 * 执行清理：把过期文件**移到** archive/trash/<时间戳>/（保持相对结构）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{apply?:boolean, nowMs?:number}} [opts]
 * @returns {{ok:boolean, applied:boolean, moved:number, movedBytes:number, trashDir:string, items:Array<object>, errors:string[]}}
 */
export function cleanup(deps, opts = {}) {
  const apply = opts.apply === true;
  const now = Number(opts.nowMs) || Date.now();
  const plan = scan(deps, now);
  if (!apply) {
    return {
      ok: true, applied: false, moved: 0, movedBytes: 0, trashDir: '',
      items: plan.items.filter((r) => r.expired > 0), errors: [],
    };
  }

  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const trashRoot = join(deps.paths.userData, TRASH_DIR, stamp);
  const errors = [];
  let moved = 0;
  let movedBytes = 0;

  for (const t of retentionTargets(deps.registry)) {
    const abs = entryPath(deps.paths, t.entry);
    if (!abs || !existsSync(abs)) continue;
    const cutoff = now - t.days * DAY_MS;

    const visit = (p) => {
      const st = statSync(p);
      if (st.isDirectory()) {
        for (const name of readdirSync(p)) visit(join(p, name));
        return;
      }
      if (st.mtimeMs >= cutoff) return;
      try {
        const rel = p.slice(deps.paths.userData.length).replace(/^\/+/, '');
        const dst = join(trashRoot, rel);
        mkdirSync(dirname(dst), { recursive: true });
        renameSync(p, dst);
        moved += 1;
        movedBytes += st.size;
      } catch (e) {
        errors.push(basename(p) + ': ' + (e instanceof Error ? e.message : String(e)));
      }
    };
    try { visit(abs); } catch { /* 忽略单条失败 */ }
  }

  return {
    ok: errors.length === 0,
    applied: true,
    moved,
    movedBytes,
    trashDir: moved ? trashRoot : '',
    items: plan.items.filter((r) => r.expired > 0),
    errors,
  };
}
