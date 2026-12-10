/**
 * play-lottery.js — 抽奖（花 30 分，可能中图或返分）
 *
 * @module dsh-bnnbot/tools/play-lottery
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { draw, LOTTERY_PRICE } from '../domain/lottery/index.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayLotteryTool(deps) {
  const ownerIds = new Set(((deps.config && deps.config.ownerIds) || []).map(String));

  return defineTool({
    name: 'play_lottery',
    description: '花 ' + LOTTERY_PRICE + ' 分抽一次奖：可能中一张图、返 5/25/80 分，或者没中。返回奖项与图片路径（发图由 QQ 侧做）。',
    parameters: {
      user_id: { type: 'string', required: true, description: '抽奖的人 openid（32 位十六进制）。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（替别人抽要主人）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          prize: { type: 'string', description: '奖项 key（none/image/small/medium/jackpot）' },
          label: { type: 'string', description: '奖项中文名' },
          text: { type: 'string', description: '结果文案' },
          imagePath: { type: 'string', description: '中图时的本地路径（其余为空）' },
          balance: { type: 'integer', description: '抽奖后余额' },
          spent: { type: 'integer', description: '本次花费' },
          refunded: { type: 'integer', description: '本次返还积分' },
          reason: { type: 'string' },
          error: { type: 'string' },
        },
      },
    },
    async execute(args) {
      const uid = assertId(args.user_id, 'user_id');
      const by = assertId(args.requested_by, 'requested_by');
      if (by !== uid && ownerIds.size > 0 && !ownerIds.has(by)) {
        return { ok: false, error: '只能给自己抽奖' };
      }
      const r = await draw(deps, { userId: uid });
      if (!r.ok) return { ok: false, reason: r.reason, balance: r.balance, error: r.text || '抽奖失败' };
      return {
        ok: true,
        prize: r.prize.key,
        label: r.prize.label,
        text: r.text,
        imagePath: r.imagePath || '',
        balance: r.balance,
        spent: r.spent,
        refunded: r.refunded,
      };
    },
    render(result) {
      if (!result.ok) return [{ type: 'text', text: '抽奖：' + (result.error || result.reason || '失败') }];
      const lines = ['🎰 ' + result.label, result.text];
      if (result.imagePath) lines.push('图片：' + result.imagePath);
      if (result.balance !== undefined) lines.push('余额 ' + result.balance);
      return [{ type: 'text', text: lines.join('\n') }];
    },
  });
}
