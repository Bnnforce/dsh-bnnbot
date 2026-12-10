/**
 * snapshot.js — 路径快照（业务包 → UI 包）
 *
 * UI 包不依赖业务运行，只读这个 JSON 拿路径。
 *
 * 关键性质：**幂等** —— 内容没变就不写盘（避免每次 apply 都产生磁盘写）。
 * 这是 2026-12-10 修正的问题：原实现只在 apply 时写一次，扩展包重启后可能读到旧快照。
 *
 * @module dsh-bnnbot/paths/snapshot
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const SNAPSHOT_VERSION = 1;

/**
 * 归一化快照内容（去掉时间戳，便于比较）。
 *
 * @param {Record<string,string>} paths
 * @returns {{version:number, paths:Record<string,string>}}
 */
export function snapshotBody(paths) {
  const out = {};
  for (const key of Object.keys(paths).sort()) {
    const v = paths[key];
    if (typeof v === 'string' && v) out[key] = v;
  }
  return { version: SNAPSHOT_VERSION, paths: out };
}

/**
 * 写快照（幂等）。
 *
 * @param {string} file 快照文件路径
 * @param {Record<string,string>} paths
 * @returns {{written:boolean, file:string, reason?:string}}
 */
export function writeSnapshot(file, paths) {
  if (!file) return { written: false, file, reason: 'no-file' };
  const body = snapshotBody(paths);
  const next = { generatedAt: new Date().toISOString(), ...body };

  const prev = readSnapshot(file);
  if (prev && prev.version === body.version && samePaths(prev.paths, body.paths)) {
    return { written: false, file, reason: 'unchanged' };
  }

  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = join(dirname(file), '.paths.snapshot.' + process.pid + '.tmp');
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
    renameSync(tmp, file);
    return { written: true, file };
  } catch (e) {
    return { written: false, file, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 读快照（缺失/损坏返回 null，不抛）。
 *
 * @param {string} file
 * @returns {{version:number, generatedAt?:string, paths:Record<string,string>}|null}
 */
export function readSnapshot(file) {
  try {
    if (!existsSync(file)) return null;
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return null;
    if (!raw.paths || typeof raw.paths !== 'object') return null;
    return raw;
  } catch {
    return null;
  }
}

/** 两份 paths 是否逐键相同。 */
export function samePaths(a, b) {
  const ka = Object.keys(a || {}).sort();
  const kb = Object.keys(b || {}).sort();
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i += 1) {
    if (ka[i] !== kb[i]) return false;
    if (a[ka[i]] !== b[kb[i]]) return false;
  }
  return true;
}
