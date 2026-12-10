/**
 * domain/pairing — 结缘（业务层，唯一实现）
 *
 * 分层（docs/统一架构-迁移映射-20261210.md）：
 *   · 算法：pick.js（加权抽人）、verdicts.js（判词库）—— 零 IO、rng 注入
 *   · 数据：data/kinds/relations.js 的 readPairingState / writePairingState
 *   · 积分：play/points/index.js 的 createStore + earn.fromPairing（**不自己造 store**）
 *   · 本文件：只做编排
 *
 * 行为（与旧实现一致）：
 *   · 一天可以反复抽，记录覆盖当天最后一条
 *   · 积分每天最多发 3 次（由 fromPairing 内部判）
 *   · 7 天前的日期键自动清掉
 *   · 被抽中过的历史用于降权（3 天 / 7 天两档）
 *
 * @module dsh-bnnbot/domain/pairing
 */

import { readPairingState, writePairingState } from '../../data/kinds/relations.js';
import { createStore, loadGameConfig } from '../../play/points/index.js';
import { fromPairing } from '../../play/points/earn.mjs';
import { pickTarget } from './pick.js';
import { pickTier, scoreInTier, pickVerdict, pickCommonality, TIERS } from './verdicts.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 保留天数。 */
export const KEEP_DAYS = 7;

/**
 * 清掉超过保留期的日期（幂等）。
 *
 * @param {object} state
 * @param {number} now
 * @returns {number} 删了几个日期
 */
export function pruneOld(state, now) {
  const cutoff = dayKeyOf(Number(now) - KEEP_DAYS * 86_400_000);
  let removed = 0;
  for (const k of Object.keys(state.days || {})) {
    if (k < cutoff) { delete state.days[k]; removed += 1; }
  }
  // history 里过期的日期一并清，防止无限增长
  for (const [openid, days] of Object.entries(state.history || {})) {
    if (!Array.isArray(days)) { delete state.history[openid]; continue; }
    const kept = days.filter((d) => typeof d === 'string' && d >= cutoff);
    if (kept.length) state.history[openid] = kept;
    else delete state.history[openid];
  }
  return removed;
}

/**
 * 今天某人抽到的记录。
 *
 * @param {object} state
 * @param {string} openid
 * @param {number} now
 * @returns {object|null}
 */
export function todayRecord(state, openid, now) {
  const rec = state.days?.[dayKeyOf(Number(now))]?.[String(openid || '')];
  return rec && typeof rec === 'object' ? rec : null;
}

/**
 * 某人在最近 N 天里被抽中几次 / 是否抽中过（给 pick.js 的 historyOf 用）。
 *
 * @param {object} state
 * @param {string} openid
 * @param {number} now
 * @returns {{hits3:number, hits7:number, everDrawn:boolean}}
 */
export function historyOf(state, openid, now) {
  const list = state.history?.[String(openid || '')];
  if (!Array.isArray(list) || list.length === 0) return { hits3: 0, hits7: 0, everDrawn: false };
  const d3 = dayKeyOf(Number(now) - 3 * 86_400_000);
  const d7 = dayKeyOf(Number(now) - 7 * 86_400_000);
  let hits3 = 0;
  let hits7 = 0;
  for (const d of list) {
    if (typeof d !== 'string') continue;
    if (d >= d3) hits3 += 1;
    if (d >= d7) hits7 += 1;
  }
  return { hits3, hits7, everDrawn: true };
}

/**
 * 抽一次结缘。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {{
 *   groupId:string,
 *   fromUser:string,
 *   candidates:Array<{openid:string, name?:string}>,
 *   botId?:string,
 *   now?:number,
 *   rng?:Function,
 * }} input
 * @returns {Promise<{ok:boolean, reason?:string, error?:string, record?:object, awarded?:number, balance?:number}>}
 */
export async function drawPairing(deps, input) {
  const now = Number(input.now) || Date.now();
  const rng = typeof input.rng === 'function' ? input.rng : Math.random;
  const gid = String(input.groupId || '');
  const from = String(input.fromUser || '');
  if (!gid || !from) return { ok: false, error: '缺少群号或发起人' };

  const state = readPairingState(deps, gid);
  pruneOld(state, now);

  const pool = (Array.isArray(input.candidates) ? input.candidates : [])
    .map((c) => ({ openid: String(c?.openid || c || ''), name: String(c?.name || '') }))
    .filter((c) => c.openid);

  const target = pickTarget({
    members: pool,
    excludeOpenid: from,
    botOpenid: String(input.botId || ''),
    historyOf: (m) => historyOf(state, m.openid, now),
    rng,
  });
  if (!target) return { ok: false, reason: 'EMPTY', error: '本群还没有可以结缘的人' };

  const tier = pickTier(rng);
  const score = scoreInTier(tier, rng);
  const verdict = pickVerdict(tier.id, rng);
  const commonality = pickCommonality('none', rng);

  // 发积分：每天前 3 次有效（上限在 fromPairing 里判）
  let awarded = 0;
  let balance;
  try {
    const store = createStore(deps, loadGameConfig(deps));
    const r = await fromPairing(store, {
      openid: from,
      points: Number(tier.points) || 0,
      dateKey: dayKeyOf(now),
      score,
      tier: tier.id,
      nowMs: now,
    });
    awarded = Number(r?.points) || 0;
    balance = r?.balance;
  } catch { /* 积分失败不影响结缘结果 */ }

  const record = {
    target: target.openid,
    targetName: target.name || '',
    score,
    tier: tier.id,
    tierLabel: tier.label,
    verdict,
    commonality,
    points: awarded,
    at: now,
  };

  const day = dayKeyOf(now);
  if (!state.days[day]) state.days[day] = {};
  state.days[day][from] = record;
  if (!state.history[target.openid]) state.history[target.openid] = [];
  if (!state.history[target.openid].includes(day)) state.history[target.openid].push(day);

  const w = await writePairingState(deps, gid, state);
  if (!w.ok) return { ok: false, error: '写入失败：' + (w.error || '未知') };

  return { ok: true, record, awarded, balance, target: { openid: target.openid, name: target.name || '' } };
}

export { TIERS };
