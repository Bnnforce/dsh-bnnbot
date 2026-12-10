/**
 * read.js — 安全读（缺失/损坏 = 空值，绝不抛）
 *
 * 所有读函数都遵循同一条约定：**读不到就返回调用方给的默认值**。
 * 理由：数据目录可能还没有（新装）、可能被用户挪走、单文件可能损坏；
 * 这些都不该让整个 bot 崩掉或让工具调用失败。
 *
 * @module dsh-bnnbot/data/io/read
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 读 JSON；失败返回 fallback。 */
export function readJson(file, fallback = null) {
  try {
    if (!existsSync(file)) return fallback;
    const v = JSON.parse(readFileSync(file, 'utf8'));
    return v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

/** 读文本；失败返回 fallback。 */
export function readText(file, fallback = '') {
  try {
    if (!existsSync(file)) return fallback;
    return readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

/**
 * 读 JSONL；跳过破损行（记入 skipped），不因一行坏掉全废。
 *
 * @returns {{items:any[], skipped:number}}
 */
export function readJsonl(file) {
  const text = readText(file, '');
  if (!text) return { items: [], skipped: 0 };
  const items = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    const s = line.trim();
    if (!s) continue;
    try { items.push(JSON.parse(s)); } catch { skipped += 1; }
  }
  return { items, skipped };
}

/** 列目录里的文件名（默认只文件，按名排序）；目录不存在返回空数组。 */
export function listFiles(dir, opts = {}) {
  try {
    const ents = readdirSync(dir, { withFileTypes: true });
    const out = [];
    for (const e of ents) {
      if (opts.dirsOnly ? e.isDirectory() : opts.filesOnly === false ? true : e.isFile()) out.push(e.name);
    }
    return out.sort();
  } catch {
    return [];
  }
}

/** 列子目录名。 */
export function listDirs(dir) {
  return listFiles(dir, { dirsOnly: true });
}

/** 文件是否存在且是普通文件。 */
export function isFile(p) {
  try { return existsSync(p) && statSync(p).isFile(); } catch { return false; }
}

/** 目录是否存在。 */
export function isDir(p) {
  try { return existsSync(p) && statSync(p).isDirectory(); } catch { return false; }
}

/** 文件大小（不存在 = 0）。 */
export function sizeOf(p) {
  try { return statSync(p).size; } catch { return 0; }
}

/** 目录递归体积（不存在 = 0）。 */
export function dirSize(dir) {
  let total = 0;
  try {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const st = statSync(abs);
      total += st.isDirectory() ? dirSize(abs) : st.size;
    }
  } catch { /* 目录不存在算 0 */ }
  return total;
}
