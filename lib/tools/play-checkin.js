/**
 * play-checkin.js — 每日签到（写工具）
 *
 * 玩法算法在 play/points/earn.mjs（旧扩展包原样搬来）。
 * 权限：注册表 points 是 `writable: self` ⇒ 只能给自己签到。
 *
 * @module dsh-bnnbot/tools/play-checkin
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { createStore, checkin, loadGameConfig, canPlaySelf } from '../play/points/index.js';
import { denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayCheckinTool(deps) {
  return defineTool({
    name: 'play_checkin',
    description: '每日签到领积分。每人每天一次，重复调用只会返回「今天已经签过了」。',
    parameters: {
      user_id: { type: 'string', required: true, description: '要签到的人 openid（32 位十六进制）。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（通常等于 user_id；替别人签不允许）。' },
      name: { type: 'string', description: '昵称（首次建档时记录，可选）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          points: { type: 'integer', description: '本次获得积分' },
          balance: { type: 'integer', description: '签到后余额' },
          totalDays: { type: 'integer', description: '累计签到天数' },
          reason: { type: 'string', description: 'ALREADY = 今天已签' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => {
        if (v.ok) return [{ type: 'text', text: '签到成功：+' + v.points + ' 分，现在 ' + v.balance + ' 分，累计 ' + v.totalDays + ' 天。' }];
        if (v.reason === 'ALREADY') return [{ type: 'text', text: '今天已经签过了。' }];
        return [{ type: 'text', text: '签到失败：' + (v.error || v.reason || '未知原因') }];
      },
    },
    async execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const requestedBy = assertId(args.requested_by, 'requested_by');

      const verdict = canPlaySelf(deps, userId, requestedBy);
      if (!verdict.allowed) return { ok: false, error: denyMessage(verdict) };

      const store = createStore(deps, loadGameConfig(deps));
      try {
        const r = await checkin(store, { openid: userId, name: args.name || '' });
        if (!r.ok) return { ok: false, reason: r.reason, balance: 0, points: 0, totalDays: 0 };
        return { ok: true, points: r.points, balance: r.balance, totalDays: r.totalDays };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
  });
}
