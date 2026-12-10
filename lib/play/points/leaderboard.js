/**
 * play/points/leaderboard.js — 排行榜（纯计算，不渲染卡片）
 *
 * 旧实现里排行榜顺带渲染 QQ 卡片；新插件不该知道卡片长什么样，
 * 所以这里只返回结构化数据，渲染交给调用方。
 *
 * @module dsh-bnnbot/play/points/leaderboard
 */

/**
 * 取群内（或全局）积分榜。
 *
 * @param {object} store 积分店铺
 * @param {{members?:string[], limit?:number}} [opts] members 给了就只统计这些人
 * @returns {Array<{openid:string, name:string, balance:number}>}
 */
export function top(store, opts = {}) {
  const limit = Math.min(Math.max(Number(opts.limit) || 10, 1), 50);
  const only = Array.isArray(opts.members) && opts.members.length
    ? new Set(opts.members.map((x) => String(x)))
    : null;

  const rows = [];
  for (const openid of store.listOpenids()) {
    if (only && !only.has(openid)) continue;
    const data = store.read(openid);
    if (!data) continue;
    rows.push({
      openid,
      name: typeof data.name === 'string' ? data.name : '',
      balance: Number(data.balance) || 0,
    });
  }
  rows.sort((a, b) => (b.balance - a.balance) || a.openid.localeCompare(b.openid));
  return rows.slice(0, limit);
}
