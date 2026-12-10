/**
 * domain/lottery — 抽奖（业务层）
 *
 * 规则（沿用旧实现）：
 *   · 每次 30 分，奖项权重之和 100
 *   · 返分用 refund（ledger 里记 refund，不算 earn，避免污染"赚了多少"统计）
 *   · 中「一张图」时从 `Bot/美图库` 随机挑一张；图库空则降级为「谢谢参与」
 *
 * 期望值：0 + 0 + 1 + 2 + 1.6 = 4.6 分（花 30，略亏，本就是娱乐）
 *
 * 发图是 QQ 侧的事：这里只返回 imagePath，由扩展包/命令发送。
 *
 * @module dsh-bnnbot/domain/lottery
 */

import { join } from 'node:path';
import { readdirSync, existsSync } from 'node:fs';
import { createStore, loadGameConfig } from '../../play/points/index.js';
import { pay, refund } from '../../play/points/spend.mjs';

/** 单次价格。 */
export const LOTTERY_PRICE = 30;

/** 奖项表（weight 之和 = 100）。 */
export const PRIZES = Object.freeze([
  { key: 'none', weight: 40, points: 0, label: '谢谢参与', text: '……没中。' },
  { key: 'image', weight: 30, points: 0, label: '一张图', text: '中了张图。拿去。' },
  { key: 'small', weight: 20, points: 5, label: '返 5 分', text: '返你 5 分。' },
  { key: 'medium', weight: 8, points: 25, label: '返 25 分', text: '25 分，收着。' },
  { key: 'jackpot', weight: 2, points: 80, label: '大奖 80 分', text: '……80 分。今天手气可以。' },
]);

/**
 * 按权重抽一个奖项（纯函数）。
 *
 * @param {Function} [random]
 * @returns {object}
 */
export function drawPrize(random = Math.random) {
  const total = PRIZES.reduce((a, b) => a + b.weight, 0);
  let r = Math.max(0, Math.min(0.999999, Number(random()) || 0)) * total;
  for (const p of PRIZES) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return PRIZES[0];
}

/**
 * 从美图库随机挑一张（拿不到返回 null）。
 *
 * @param {{paths:object}} deps
 * @param {Function} [random]
 * @returns {string|null}
 */
export function pickImage(deps, random = Math.random) {
  const dirs = [deps.paths && deps.paths.imageRoot].filter(Boolean);
  const exts = /\.(jpe?g|png|webp|gif)$/i;
  for (const dir of dirs) {
    if (!dir || !existsSync(dir)) continue;
    let files = [];
    try { files = readdirSync(dir).filter((f) => exts.test(f)).sort(); } catch { continue; }
    if (!files.length) continue;
    return join(dir, files[Math.floor(Math.max(0, Math.min(0.999999, Number(random()) || 0)) * files.length)]);
  }
  return null;
}

/**
 * 抽一次。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {{userId:string, now?:number, random?:Function}} input
 * @returns {Promise<{ok:boolean, reason?:string, prize?:object, text?:string, imagePath?:string|null, balance?:number, spent?:number, refunded?:number}>}
 */
export async function draw(deps, input) {
  const now = Number(input.now) || Date.now();
  const random = typeof input.random === 'function' ? input.random : Math.random;
  const store = createStore(deps, loadGameConfig(deps));
  const uid = String(input.userId || '');
  if (!uid) return { ok: false, reason: 'INVALID', text: '缺少 user_id' };

  const paid = await pay(store, { openid: uid, price: LOTTERY_PRICE, reason: '抽奖', nowMs: now });
  if (!paid.ok) {
    return { ok: false, reason: paid.reason || 'NO_MONEY', balance: Number(paid.balance) || 0, text: '积分不够，抽奖要 ' + LOTTERY_PRICE + ' 分' };
  }

  const prize = drawPrize(random);
  let refunded = 0;
  if (prize.points > 0) {
    try {
      // ★ spend.refund 的参数叫 amount（不是 points）——参数名错了会静默返 0，实测踩过
      await refund(store, { openid: uid, amount: prize.points, reason: '抽奖:' + prize.key, nowMs: now });
      refunded = prize.points;
    } catch { /* 返分失败不影响奖项判定 */ }
  }

  let imagePath = null;
  let finalPrize = prize;
  let text = prize.text;
  if (prize.key === 'image') {
    imagePath = pickImage(deps, random);
    if (!imagePath) {
      finalPrize = PRIZES[0];
      text = '（图库空的，下次给你补。）';
    }
  }

  let balance;
  try { balance = Number(store.read(uid)?.balance); } catch { balance = undefined; }

  return {
    ok: true,
    prize: finalPrize,
    text,
    imagePath,
    balance,
    spent: LOTTERY_PRICE,
    refunded,
  };
}
