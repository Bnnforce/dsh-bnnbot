/**
 * play-fortune.js — 每日抽签（写工具）
 *
 * 抽签结果用「日期键 + openid」做种子，同一人同一天结果固定且不可重刷。
 *
 * @module dsh-bnnbot/tools/play-fortune
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { createStore, loadGameConfig, canPlaySelf } from '../play/points/index.js';
import { denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';


import { drawFortune, fortuneDateKey } from '../play/games.mjs';
import { fromFortune } from '../play/points/earn.mjs';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayFortuneTool(deps) {
  return defineTool({
    name: 'play_fortune',
    description: '每日抽签。每人每天一次，结果由「日期+openid」固定，重刷也是同一支签。',
    parameters: {
      user_id: { type: 'string', required: true, description: '抽签的人 openid。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（替你抽不允许）。' },
      name: { type: 'string', description: '昵称（首次建档时记录）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          tier: { type: 'string', description: '签的档位名' },
          score: { type: 'integer', description: '签分 1-10' },
          line: { type: 'string', description: '签文' },
          points: { type: 'integer', description: '本次获得积分' },
          balance: { type: 'integer' },
          reason: { type: 'string', description: 'ALREADY = 今天已抽过' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => {
        if (v.ok) return [{ type: 'text', text: '今日签：' + v.tier + '（' + v.score + '/10）' + (v.line ? '——' + v.line : '') + '，+' + v.points + ' 分，余额 ' + v.balance + '。' }];
        if (v.reason === 'ALREADY') return [{ type: 'text', text: '今天已经抽过了。' }];
        return [{ type: 'text', text: '抽签失败：' + (v.error || v.reason || '未知原因') }];
      },
    },
    async execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const verdict = canPlaySelf(deps, userId, requestedBy);
      if (!verdict.allowed) return { ok: false, error: denyMessage(verdict) };

      const store = createStore(deps, loadGameConfig(deps));
      try {
        const dateKey = fortuneDateKey(Date.now());
        const drawn = drawFortune({ seed: dateKey + '|' + userId });
        const r = await fromFortune(store, { openid: userId, score: drawn.score, dateKey, name: args.name || '' });
        if (!r.ok) return { ok: false, reason: r.reason, tier: drawn.tier.label, score: drawn.score, line: drawn.line, points: 0, balance: 0 };
        return {
          ok: true, tier: drawn.tier.label, score: drawn.score, line: drawn.line,
          points: r.points, balance: r.balance,
        };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });
}
