/**
 * events/handlers/persona.js — 消息事件 → 人格状态（情绪轴 / 关系分）
 *
 * 这是「人格写入」回落点：以前算法在 bnnbotbox 里、靠自己接消息；
 * 现在算法留在本插件，事件由扩展包通过总线投递。
 *
 * 两条纪律：
 *   · **不猜分**：关系分的加分类型（reply/mention/bot）需要「她有没有回复」「有没有 @」，
 *     事件里暂时只有文本。凭文本猜会改变对外行为，所以这里只做确定性部分
 *     （衰减 + 消息计数 + 首次见面时间）。
 *   · **有节流**：情绪轴每 N 秒最多落盘一次，避免每条消息一次写盘。
 *
 * @module dsh-bnnbot/events/handlers/persona
 */

import { readMoodAxes, writeMoodAxes } from '../../data/kinds/mood.js';
import { touchRelation } from '../../data/kinds/relations.js';
import {
  ALPHA,
  EMPTY_AXES,
  extractSignals,
  applyTimeRevert,
  drift,
  refreshDerived,
} from '../../persona/mood-state.mjs';

/** 情绪轴最小落盘间隔（毫秒）。 */
export const MOOD_MIN_INTERVAL_MS = 15_000;

/**
 * 情绪轴 handler。
 *
 * @param {{paths:object, registry:object, logger?:object}} deps
 * @param {{intervalMs?:number, now?:()=>number}} [opts]
 * @returns {(payload:object)=>Promise<void>}
 */
export function createMoodHandler(deps, opts = {}) {
  const interval = Number.isFinite(Number(opts.intervalMs)) ? Number(opts.intervalMs) : MOOD_MIN_INTERVAL_MS;
  const clock = typeof opts.now === 'function' ? opts.now : () => Date.now();
  let lastWriteAt = 0;

  return async function onMessage(payload) {
    const now = Number(payload.ts) || clock();
    if (lastWriteAt && now - lastWriteAt < interval) return;
    try {
      const cur = readMoodAxes(deps);
      const prev = cur.found ? { ...cur.axes, samples: cur.samples, updatedAt: cur.updatedAt } : { ...EMPTY_AXES };
      const signals = extractSignals(payload.text);
      const timed = applyTimeRevert(prev, now);
      const next = refreshDerived(drift(timed, signals, now, ALPHA));
      const w = writeMoodAxes(deps, next);
      if (w.ok) lastWriteAt = now;
    } catch { /* 注册表没登记这个数据项时跳过，不影响其它 handler */ }
  };
}

/**
 * 关系分 handler：衰减 + 计数（不猜分）。
 *
 * @param {{paths:object, registry:object, logger?:object, config?:object}} deps
 * @returns {(payload:object)=>Promise<void>}
 */
export function createRelationHandler(deps) {
  const cfg = (deps.config && deps.config.relations) || {};
  return async function onMessage(payload) {
    const now = Number(payload.ts) || Date.now();
    try {
      await touchRelation(deps, payload.groupId, payload.senderId, now, cfg);
    } catch { /* 同上：环境缺数据项就跳过 */ }
  };
}
