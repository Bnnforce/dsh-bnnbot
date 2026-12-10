/**
 * kinds/relations.js — 关系（读）
 *
 * 两个来源：
 *   · content/relations/interactions/<gid>.json   两人互动计分（close/closeness/sync/tension）
 *   · content/relations/pairing/group_<gid>.json  每日结缘结果（score/tier/verdict）
 *
 * 第三个来源：
 *   · content/relations/scores/<gid>.json  每人的关系分与等级（L0-L3），衰减/计分算法在 persona/relationship.mjs
 *
 * @module dsh-bnnbot/data/kinds/relations
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readJson, isFile } from '../io/read.js';
import { writeJsonAtomic } from '../io/write.js';
import { withLock } from '../io/lock.js';
import { readDir, kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';
import { levelForScore, relationshipTag, DEFAULT_LEVEL_BOUNDS, TEMP_ATTITUDE_COLD, applyDecay, lazyExpireAttitude } from '../../persona/relationship.mjs';

const MAX_ROWS = 30;

/**
 * 读某个群的互动表。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Record<string, object>}
 */
export function readInteractions(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const file = join(readDir(deps, 'relationsInteractions'), gid + '.json');
  if (!isFile(file)) return {};
  const raw = readJson(file, {});
  return raw && typeof raw === 'object' ? raw : {};
}

/**
 * 和某个人相关的关系行（按亲密度降序）。
 *
 * 互动表的键是 `uidA|uidB`，两个方向都算。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @param {number} [limit]
 * @returns {Array<{peer:string, closeness:number, interactions:number, close:boolean, sync:number, tension:number}>}
 */
export function relationsOf(deps, groupId, userId, limit) {
  const uid = assertId(userId, 'user_id');
  const table = readInteractions(deps, groupId);
  const rows = [];
  for (const key of Object.keys(table)) {
    const [a, b] = key.split('|');
    if (a !== uid && b !== uid) continue;
    const peer = a === uid ? b : a;
    const e = table[key] || {};
    rows.push({
      peer: String(peer || ''),
      closeness: Math.round((Number(e.closeness) || 0) * 1000) / 1000,
      interactions: Number(e.interactions) || 0,
      close: e.close === true,
      sync: Number(e.sync) || 0,
      tension: Number(e.tension) || 0,
    });
  }
  rows.sort((x, y) => (y.closeness - x.closeness) || (y.interactions - x.interactions));
  return rows.slice(0, Math.min(Math.max(Number(limit) || 10, 1), MAX_ROWS));
}

/**
 * 读某天的结缘结果。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} [date]
 * @returns {{found:boolean, date:string, items:Array<object>, note?:string}}
 */
export function readPairing(deps, groupId, date) {
  const gid = assertId(groupId, 'group_id');
  const file = join(readDir(deps, 'relationsPairing'), 'group_' + gid + '.json');
  if (!isFile(file)) return { found: false, date: '', items: [], note: '这个群还没有结缘记录' };
  const raw = readJson(file, {}) || {};
  const days = raw.days && typeof raw.days === 'object' ? raw.days : {};
  const keys = Object.keys(days).sort();
  const day = String(date || '').trim() || keys[keys.length - 1] || '';
  if (!day || !days[day]) return { found: false, date: day, items: [], note: '这天没有结缘记录' };

  const items = [];
  for (const uid of Object.keys(days[day])) {
    const e = days[day][uid] || {};
    items.push({
      from: uid,
      to: String(e.target || ''),
      toName: String(e.targetName || ''),
      score: Number(e.score) || 0,
      tier: String(e.tier || ''),
      tierLabel: String(e.tierLabel || ''),
      verdict: String(e.verdict || ''),
    });
  }
  items.sort((a, b) => b.score - a.score);
  return { found: true, date: day, items };
}

/**
 * 读某个群的关系分表。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Record<string, object>}
 */
export function readScores(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const file = join(readDir(deps, 'relationsScores'), gid + '.json');
  if (!isFile(file)) return {};
  const raw = readJson(file, {});
  return raw && typeof raw === 'object' ? raw : {};
}

/**
 * 某人在某群的关系分视图（等级按当前 score 重算，不信档案里可能过期的 level）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @returns {{found:boolean, score:number, level:string, tag:string, tempAttitude:string, messageCount:number, lastDecayAt:number}}
 */
export function scoreOf(deps, groupId, userId) {
  const uid = assertId(userId, 'user_id');
  const table = readScores(deps, groupId);
  const e = table[uid];
  if (!e || typeof e !== 'object') {
    return { found: false, score: 0, level: '', tag: '', tempAttitude: '', messageCount: 0, lastDecayAt: 0 };
  }
  const score = Number.isFinite(Number(e.score)) ? Number(e.score) : 0;
  const level = levelForScore(score, DEFAULT_LEVEL_BOUNDS);
  const att = String(e.temporaryAttitude || '');
  const exp = Number(e.temporaryAttitudeExpiresAt) || 0;
  return {
    found: true,
    score,
    level,
    tag: relationshipTag(level, null),
    tempAttitude: exp && exp > Date.now() ? (att || TEMP_ATTITUDE_COLD) : '',
    messageCount: Number(e.messageCount) || 0,
    lastDecayAt: Number(e.lastDecayAt) || 0,
  };
}

/* ─────────────────────────── 写 ─────────────────────────── */

/**
 * 关系分条目的默认形状（与旧数据一致，别改字段名）。
 *
 * @param {number} now
 * @returns {object}
 */
export function emptyScoreEntry(now) {
  return {
    level: 'L0',
    score: 0,
    lastDecayAt: 0,
    updatedAt: 0,
    scoreCooldowns: { reply: 0, mention: 0, bot: 0 },
    temporaryAttitude: '',
    temporaryAttitudeExpiresAt: 0,
    firstMetAt: Number(now) || Date.now(),
    messageCount: 0,
  };
}

/**
 * 读某人的关系分条目（原始形状）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @returns {{found:boolean, entry:object|null, file:string}}
 */
export function readScoreEntry(deps, groupId, userId, opts = {}) {
  const gid = assertId(groupId, 'group_id');
  const uid = assertId(userId, 'user_id');
  // opts.forWrite：读-改-写场景必须读**即将写入的那个文件**。
  // 否则新目录还没建时 readDir 会回退到旧位置，读到生产旧数据再写进新路径（实测踩到：
  // 一条消息把 messageCount 从 3 变成 4，firstMetAt 还是别人的）。
  const dir = opts.forWrite ? kindPath(deps.paths, deps.registry, 'relationsScores') : readDir(deps, 'relationsScores');
  const file = join(dir, gid + '.json');
  const table = isFile(file) ? readJson(file, {}) : {};
  const entry = table && typeof table === 'object' ? table[uid] : null;
  return { found: !!entry, entry: entry && typeof entry === 'object' ? entry : null, file };
}

/**
 * 写某人的关系分条目（整表读-改-写，持锁）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @param {object} entry
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function writeScoreEntry(deps, groupId, userId, entry) {
  const gid = assertId(groupId, 'group_id');
  const uid = assertId(userId, 'user_id');
  // 写路径恒为新路径（readDir 在新目录缺失时会回退旧位置，写不能跟）
  const dir = kindPath(deps.paths, deps.registry, 'relationsScores');
  const file = join(dir, gid + '.json');
  mkdirSync(dir, { recursive: true });
  return withLock(file, async () => {
    const table = isFile(file) ? readJson(file, {}) : {};
    const next = table && typeof table === 'object' ? table : {};
    next[uid] = entry;
    const w = writeJsonAtomic(file, next);
    return w.ok ? { ok: true } : { ok: false, error: w.error };
  });
}

/**
 * 一条消息 → 关系分条目（衰减 + 计数 + 首次见面时间）。
 *
 * **不动 score**：计分要「回复/@/点名」这类信号，事件里暂时只有文本，
 * 凭文本猜分位会改变对外行为。这里只做确定性部分。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @param {number} now
 * @param {object} [cfg] decay_per_day / level_bounds
 * @returns {Promise<{ok:boolean, entry?:object, error?:string}>}
 */
export async function touchRelation(deps, groupId, userId, now, cfg = {}) {
  const at = Number(now) || Date.now();
  const { entry } = readScoreEntry(deps, groupId, userId, { forWrite: true });
  let next = entry ? { ...emptyScoreEntry(at), ...entry } : emptyScoreEntry(at);
  next = applyDecay(next, at, cfg);
  next = lazyExpireAttitude(next, at);
  next.messageCount = Math.max(0, Number(next.messageCount) || 0) + 1;
  if (!Number(next.firstMetAt)) next.firstMetAt = at;
  if (!Number(next.lastDecayAt)) next.lastDecayAt = at;
  const w = await writeScoreEntry(deps, groupId, userId, next);
  return w.ok ? { ok: true, entry: next } : { ok: false, error: w.error };
}

/* ─────────────────── 配对状态（原始形状，domain 层用）─────────────────── */

/**
 * 配对状态文件路径（写路径恒为新路径）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function pairingStateFile(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  return join(kindPath(deps.paths, deps.registry, 'relationsPairing'), 'group_' + gid + '.json');
}

/**
 * 读配对原始状态。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {{version:number, gid:string, days:object, history:object}}
 */
export function readPairingState(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const raw = readJson(pairingStateFile(deps, gid), null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: 1, gid, days: {}, history: {} };
  }
  return {
    version: 1,
    gid,
    days: raw.days && typeof raw.days === 'object' ? raw.days : {},
    history: raw.history && typeof raw.history === 'object' ? raw.history : {},
  };
}

/**
 * 写配对原始状态（持锁，原子写）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {object} state
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function writePairingState(deps, groupId, state) {
  const file = pairingStateFile(deps, groupId);
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  return withLock(file, async () => {
    const w = writeJsonAtomic(file, state);
    return w.ok ? { ok: true } : { ok: false, error: w.error };
  });
}
