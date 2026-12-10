/**
 * kinds/mood.js — 情感（读）
 *
 * 两个来源，别混：
 *   · state/mood-axes.json        当前六轴（valence/arousal/calm/expressiveness/playfulness/rapport）
 *   · content/mood/<YYYY-MM-DD>.json  逐日八维快照（mood/energy/connection/composure/closeness/patience/confidence/focus）
 *
 * 读写权：轴由插件维护（writable=system），这里只读。
 *
 * @module dsh-bnnbot/data/kinds/mood
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readJson, listFiles, isFile } from '../io/read.js';
import { writeJsonAtomic } from '../io/write.js';
import { withLock } from '../io/lock.js';
import { fileEntryOf, readDir, kindPath } from '../registry.js';
import { normalizeAxes } from '../../persona/mood-state.mjs';

const AXIS_KEYS = ['valence', 'arousal', 'calm', 'expressiveness', 'playfulness', 'rapport'];

/**
 * 当前情感轴。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{found:boolean, axes:Record<string,number>, samples:number, updatedAt:number, note?:string}}
 */
export function readMoodAxes(deps) {
  const { read } = fileEntryOf(deps, 'states', 'moodAxes');
  const data = read ? readJson(read, null) : null;
  if (!data || typeof data !== 'object') {
    return { found: false, axes: {}, samples: 0, updatedAt: 0, note: '还没有情感轴快照' };
  }
  const axes = {};
  for (const k of AXIS_KEYS) {
    const v = Number(data[k]);
    if (Number.isFinite(v)) axes[k] = Math.round(v * 1000) / 1000;
  }
  return {
    found: true,
    axes,
    samples: Number(data.samples) || 0,
    updatedAt: Number(data.updatedAt) || 0,
  };
}

/**
 * 有快照的日期（升序）。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {string[]}
 */
export function listMoodDays(deps) {
  const dir = readDir(deps, 'mood');
  return listFiles(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

/**
 * 读某天八维（不给日期 = 最近一天）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} [date]
 * @returns {{found:boolean, date:string, dims:Record<string,number>, samples:number, note?:string}}
 */
export function readMoodDay(deps, date) {
  const days = listMoodDays(deps);
  const asked = String(date || '').trim();
  const day = asked || days[days.length - 1] || '';
  if (!day) return { found: false, date: '', dims: {}, samples: 0, note: '还没有逐日情感快照' };
  const file = join(readDir(deps, 'mood'), day + '.json');
  if (!isFile(file)) return { found: false, date: day, dims: {}, samples: 0, note: '这一天没有快照' };
  const raw = readJson(file, {}) || {};
  const dims = {};
  for (const k of Object.keys(raw)) {
    if (k === 'date' || k === 'samples' || k === 'updatedAt') continue;
    const v = Number(raw[k]);
    if (Number.isFinite(v)) dims[k] = Math.round(v * 1000) / 1000;
  }
  return { found: true, date: day, dims, samples: Number(raw.samples) || 0 };
}

/* ─────────────────────────── 写 ─────────────────────────── */

/**
 * 写当前六轴（内部维护，模型不可写）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {object} axes 六轴 + samples + updatedAt
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeMoodAxes(deps, axes) {
  const { write } = fileEntryOf(deps, 'states', 'moodAxes', { forWrite: true });
  if (!write) return { ok: false, error: '注册表里没有 moodAxes' };
  const next = normalizeAxes(axes);
  // 只落六轴 + 计数，别把内部字段写进去
  const payload = {};
  for (const k of AXIS_KEYS) payload[k] = next[k];
  payload.samples = next.samples;
  payload.updatedAt = next.updatedAt || Date.now();
  mkdirSync(write.slice(0, write.lastIndexOf('/')), { recursive: true });
  const w = writeJsonAtomic(write, payload);
  return w.ok ? { ok: true, path: write } : { ok: false, error: w.error };
}

/**
 * 写某天八维快照。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} date YYYY-MM-DD
 * @param {object} dims 八维
 * @param {{samples?:number}} [meta]
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeMoodDay(deps, date, dims, meta = {}) {
  const day = String(date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: '日期必须是 YYYY-MM-DD' };
  const dir = kindPath(deps.paths, deps.registry, 'mood');
  const file = join(dir, day + '.json');
  const payload = {};
  for (const [k, v] of Object.entries(dims || {})) {
    const n = Number(v);
    if (Number.isFinite(n)) payload[k] = Math.round(n * 1000) / 1000;
  }
  payload.samples = Math.max(0, Number(meta.samples) || 0);
  payload.updatedAt = Date.now();
  mkdirSync(dir, { recursive: true });
  const w = writeJsonAtomic(file, payload);
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}
