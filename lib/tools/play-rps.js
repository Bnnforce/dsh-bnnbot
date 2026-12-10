/**
 * play-rps.js — 猜拳（写工具）
 *
 * 出拳 → 机器人随机出 → 判定 → 按输赢发扣分。
 *
 * @module dsh-bnnbot/tools/play-rps
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { createStore, loadGameConfig, canPlaySelf } from '../play/points/index.js';
import { denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';


import { normalizeRps, pickBlindHand, judgeRps } from '../play/games.mjs';
import { fromRps } from '../play/points/earn.mjs';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayRpsTool(deps) {
  return defineTool({
    name: 'play_rps',
    description: '和爱莉希雅猜拳。赢 +2 / 平 0 / 输 -1（不会扣成负数），每局都算一次玩法次数。',
    parameters: {
      user_id: { type: 'string', required: true, description: '出拳的人 openid。' },
      hand: { type: 'string', required: true, enum: ['石头', '剪刀', '布'], description: '出什么。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid。' },
      name: { type: 'string', description: '昵称（首次建档时记录）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          myHand: { type: 'string', required: true },
          botHand: { type: 'string', required: true },
          result: { type: 'string', required: true, description: 'win / tie / lose' },
          points: { type: 'integer', description: '本次积分变化（可为负）' },
          balance: { type: 'integer' },
          reason: { type: 'string', description: 'GAME_CAP = 今天这个玩法的分拿满了' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => {
        const zh = v.result === 'win' ? '你赢了' : v.result === 'tie' ? '平局' : '你输了';
        const delta = v.points > 0 ? '+' + v.points : String(v.points);
        return [{ type: 'text', text: '你出' + v.myHand + '，她出' + v.botHand + ' → ' + zh + '（' + delta + '），余额 ' + v.balance + '。' }];
      },
    },
    async execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const hand = String(args.hand || '').trim();
      const verdict = canPlaySelf(deps, userId, requestedBy);
      if (!verdict.allowed) return { ok: false, myHand: hand, botHand: '', result: 'none', error: denyMessage(verdict) };

      const store = createStore(deps, loadGameConfig(deps));
      try {
        // normalizeRps 只做输入归一（"rock"→"石头"）；playRps 返回的是文案，不能拿来判定
        const mine = normalizeRps(hand);
        if (!mine) return { ok: false, myHand: hand, botHand: '', result: 'none', error: '出拳只认 石头 / 剪刀 / 布' };
        const theirs = pickBlindHand();
        const result = judgeRps(mine, theirs);
        const r = await fromRps(store, { openid: userId, result, name: args.name || '' });
        const points = Number(r.delta) || 0;
        if (!r.ok) {
          return { ok: false, myHand: mine, botHand: theirs, result, points: 0, balance: r.balance || 0, reason: r.reason };
        }
        return { ok: true, myHand: mine, botHand: theirs, result, points, balance: r.balance };
      } catch (e) {
        return { ok: false, myHand: hand, botHand: '', result: 'none', balance: 0, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });
}
