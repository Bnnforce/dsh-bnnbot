/**
 * play-dice.js — 掷骰子（写工具）
 *
 * 支持 2d6 / d20 / 3d10+2 这类表达式；不填默认 1d6。
 *
 * @module dsh-bnnbot/tools/play-dice
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { createStore, loadGameConfig, canPlaySelf } from '../play/points/index.js';
import { denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';


import { rollDiceData } from '../play/games.mjs';
import { fromPlay } from '../play/points/earn.mjs';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayDiceTool(deps) {
  return defineTool({
    name: 'play_dice',
    description: '掷骰子，支持 2d6 / d20 / 3d10+2，不填默认 1d6。有分成功能，但每天每玩法限次数。',
    parameters: {
      user_id: { type: 'string', required: true, description: '掷骰子的人 openid。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid。' },
      expr: { type: 'string', description: '骰子表达式，默认 1d6。' },
      name: { type: 'string', description: '昵称（首次建档时记录）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          label: { type: 'string', description: '表达式' },
          rolls: { type: 'array', items: { type: 'integer' }, description: '每颗骰子的点数' },
          total: { type: 'integer', description: '总点数（含修正）' },
          points: { type: 'integer', description: '本次积分变化' },
          balance: { type: 'integer' },
          reason: { type: 'string' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => {
        if (!v.ok) return [{ type: 'text', text: '掷骰失败：' + (v.error || v.reason || '未知原因') }];
        return [{ type: 'text', text: v.label + ' = ' + v.total + '（' + v.rolls.join('+') + '），积分 ' + (v.points > 0 ? '+' + v.points : String(v.points)) + '，余额 ' + v.balance }];
      },
    },
    async execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const verdict = canPlaySelf(deps, userId, requestedBy);
      if (!verdict.allowed) return { ok: false, label: '', rolls: [], total: 0, error: denyMessage(verdict) };

      const store = createStore(deps, loadGameConfig(deps));
      try {
        const data = rollDiceData(String(args.expr || '1d6'), undefined);
        if (!data || data.invalid) return { ok: false, label: String(args.expr || ''), rolls: [], total: 0, error: '表达式不对，试试 2d6 / d20 / 3d10+2' };
        const r = await fromPlay(store, { openid: userId, name: args.name || '', gameId: 'dice' });
        return {
          ok: Boolean(r.ok),
          label: data.label,
          rolls: data.rolls,
          total: data.total,
          points: Number(r.delta) || 0,
          balance: Number(r.balance) || 0,
          ...(r.ok ? {} : { reason: r.reason }),
        };
      } catch (e) {
        return { ok: false, label: '', rolls: [], total: 0, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });
}
