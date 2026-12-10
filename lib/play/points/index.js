/**
 * play/points/index.js — 积分门面（把店铺接到新插件的路径层与配置层）
 *
 * 这里只做三件事：
 *   ① 按注册表算出「写新路径 / 读旧优先」的双根
 *   ② 把 玩法参数（config/game.json）喂给店铺
 *   ③ 暴露几个常用动作给工具层
 *
 * 玩法算法本身在 earn.mjs / spend.mjs（从旧扩展包 1:1 搬来，未改逻辑）。
 *
 * @module dsh-bnnbot/play/points
 */

import { join } from 'node:path';
import { createPointsStore } from './store.mjs';
import { DEFAULT_POINTS_CONFIG, mergePointsConfig } from './config.mjs';
import { doCheckin, todayStatus } from './earn.mjs';
import { pay, refund } from './spend.mjs';
import { kindDir, kindPath, getEntry } from '../../data/registry.js';
import { canWrite } from '../../data/policy.js';
import { readJson } from '../../data/io/read.js';

/**
 * 读玩法参数（config/game.json），缺失用默认值。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {object}
 */
export function loadGameConfig(deps) {
  try {
    const file = join(kindDir(deps.paths, deps.registry, 'points').path, '..', '..', 'config', 'game.json');
    const raw = readJson(file, null);
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/**
 * 建积分店铺（双根：写新路径，读旧路径优先）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {object} [cfgOverride]
 * @returns {object} store
 */
export function createStore(deps, cfgOverride) {
  const writeRoot = kindPath(deps.paths, deps.registry, 'points');
  const readRoot = kindDir(deps.paths, deps.registry, 'points').path;
  const cfg = mergePointsConfig(DEFAULT_POINTS_CONFIG, cfgOverride || {});
  return createPointsStore({ dataRoot: writeRoot, readRoot, cfg });
}

/**
 * 签到。
 *
 * @param {object} store
 * @param {{openid:string, name?:string, nowMs?:number}} p
 */
export function checkin(store, p) {
  return doCheckin(store, p);
}

/**
 * 今日状态。
 *
 * @param {object} store
 * @param {string} openid
 * @param {number} [nowMs]
 */
export function statusOf(store, openid, nowMs) {
  return todayStatus(store, openid, nowMs);
}

/**
 * 扣分 / 退分。
 */
export const spend = pay;
export const giveBack = refund;

/**
 * 玩法写入的权限判定：只能写自己的档案。
 *
 * 注册表 points 是 `writable: self` —— 群友给自己签到/抽签/猜拳/掷骰子，
 * 替别人一律拒。收在这里，玩法工具共用一份，避免各写一遍。
 *
 * @param {object} deps
 * @param {string} userId 要写谁的档案
 * @param {string} requestedBy 发起人
 * @returns {{allowed:boolean, rule:string, reason:string}}
 */
export function canPlaySelf(deps, userId, requestedBy) {
  const entry = getEntry(deps.registry, 'kinds', 'points') || { writable: 'none' };
  return canWrite({
    entry,
    requestedBy,
    ownerIds: (deps.config && deps.config.ownerIds) || [],
    ownerId: userId,
    action: 'update',
  });
}

export { DEFAULT_POINTS_CONFIG };
