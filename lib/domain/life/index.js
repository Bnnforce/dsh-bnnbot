/**
 * domain/life — 生活流（业务层）
 *
 * 每小时给她记一条「她在做什么」：`content/life/group_<gid>/today.jsonl`
 *   `{at, hour, activity, detail, mood:{mood,energy}}`
 *
 * 设计（沿用旧实现）：
 *   · 活动类型本地挑选（rest / check_time / recall / organize / idle_think），**不调 LLM**
 *   · 深夜偏向 rest；最近 3 小时重复 ≥2 次就降级成 idle_think（避免总是同一件事）
 *   · 文案来自本地池子，语气稳定、可控
 *   · 情绪取当前情感轴（没有就用中性）
 *
 * @module dsh-bnnbot/domain/life
 */

import { appendLifeRow } from '../../data/kinds/life.js';
import { readMoodAxes } from '../../data/kinds/mood.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 活动类型。 */
export const KINDS = Object.freeze(['rest', 'check_time', 'recall', 'organize', 'idle_think']);

/** 文案池（每类几条，语气克制，不玩梗）。 */
const POOLS = Object.freeze({
  rest: ['靠在椅背上闭了会儿眼。', '把窗推开一点，让风进来。', '沙发上缩着，什么也没做。'],
  check_time: ['看了眼时间，又继续手上的事。', '划了下手机，没什么新消息。', '抬头看了眼钟。'],
  recall: ['想起很久以前的一件小事。', '翻了翻旧照片。', '脑子里忽然闪过一个名字。'],
  organize: ['把桌面上的东西归了归位。', '整理了会儿收藏夹。', '把散着的书摞起来。'],
  idle_think: ['发了会儿呆。', '听着外面的声音出神。', '想到一半就停了。'],
});

/**
 * 挑一个活动类型（纯函数）。
 *
 * @param {{hour:number, recentKinds?:string[], rng?:Function}} p
 * @returns {string}
 */
export function pickKind(p) {
  const hour = Number(p.hour) || 0;
  const recent = Array.isArray(p.recentKinds) ? p.recentKinds : [];
  const rng = typeof p.rng === 'function' ? p.rng : Math.random;

  let kind;
  if (hour >= 0 && hour < 6) kind = 'rest';
  else {
    const weights = [
      ['check_time', 0.3], ['recall', 0.2], ['organize', 0.2], ['idle_think', 0.3],
    ];
    const r = rng();
    let acc = 0;
    kind = 'idle_think';
    for (const [k, w] of weights) {
      acc += w;
      if (r < acc) { kind = k; break; }
    }
  }

  // 最近 3 小时重复 ≥2 次 → 降级
  const sameCount = recent.slice(-3).filter((k) => k === kind).length;
  if (sameCount >= 2) kind = 'idle_think';
  return kind;
}

/**
 * 渲染一条文案（纯函数）。
 *
 * @param {string} kind
 * @param {{rng?:Function}} [opts]
 * @returns {string}
 */
export function renderDetail(kind, opts = {}) {
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const pool = POOLS[kind] || POOLS.idle_think;
  return pool[Math.floor(rng() * pool.length)] || pool[0];
}

/**
 * 当前心情数值（0-1）。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{mood:number, energy:number}}
 */
export function moodOf(deps) {
  try {
    const ax = readMoodAxes(deps);
    if (!ax.found) return { mood: 0.5, energy: 0.5 };
    const valence = Number(ax.axes.valence);
    const arousal = Number(ax.axes.arousal);
    return {
      mood: Number.isFinite(valence) ? Math.round(valence * 100) / 100 : 0.5,
      energy: Number.isFinite(arousal) ? Math.round(arousal * 100) / 100 : 0.5,
    };
  } catch {
    return { mood: 0.5, energy: 0.5 };
  }
}

/**
 * 给一个群记一条（tick）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{groupId:string, now?:number, recentKinds?:string[], rng?:Function}} input
 * @returns {{ok:boolean, activity?:string, detail?:string, error?:string}}
 */
export function tickGroup(deps, input) {
  const now = Number(input.now) || Date.now();
  const d = new Date(now);
  const hour = d.getHours();
  const kind = pickKind({ hour, recentKinds: input.recentKinds, rng: input.rng });
  const detail = renderDetail(kind, { rng: input.rng });
  const r = appendLifeRow(deps, input.groupId, {
    at: now, hour, activity: kind, detail, mood: moodOf(deps), dayKey: dayKeyOf(now),
  });
  return r.ok ? { ok: true, activity: kind, detail } : { ok: false, error: r.error };
}
