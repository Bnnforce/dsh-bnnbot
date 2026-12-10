/**
 * play-pairing.js — 结缘（写工具）
 *
 * 只做适配：校验参数 → 取候选 → 调 domain/pairing → 结构化返回。
 * 算法与落库在 domain 层，卡片渲染在扩展包侧。
 *
 * @module dsh-bnnbot/tools/play-pairing
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { drawPairing } from '../domain/pairing/index.js';
import { listMemberCandidates } from '../data/kinds/members.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makePlayPairingTool(deps) {
  const ownerIds = new Set(((deps.config && deps.config.ownerIds) || []).map(String));

  return defineTool({
    name: 'play_pairing',
    description: '抽一个本群群友结缘：加权随机（被抽中过的人权重低），出缘分值、档位与判词。一天可多次，积分每天最多 3 次。',
    parameters: {
      user_id: { type: 'string', required: true, description: '要结缘的人 openid（32 位十六进制）。' },
      group_id: { type: 'string', required: true, description: '群 openid。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（替别人结缘需要是主人）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          target: { type: 'string', description: '被抽中的人 openid' },
          targetName: { type: 'string' },
          score: { type: 'integer', description: '缘分值 20-99' },
          tier: { type: 'string', description: '档位 id（destined/blessed/fated/passing/apart）' },
          tierLabel: { type: 'string', description: '档位中文名' },
          verdict: { type: 'string', description: '判词' },
          commonality: { type: 'string', description: '共同点' },
          points: { type: 'integer', description: '本次获得积分（0 = 今天已达上限）' },
          balance: { type: 'integer', description: '结缘后的积分余额' },
          reason: { type: 'string' },
          error: { type: 'string' },
        },
      },
    },
    async execute(args) {
      const uid = assertId(args.user_id, 'user_id');
      const gid = assertId(args.group_id, 'group_id');
      const by = assertId(args.requested_by, 'requested_by');
      if (by !== uid && ownerIds.size > 0 && !ownerIds.has(by)) {
        return { ok: false, error: '只能给自己结缘' };
      }
      const r = await drawPairing(deps, {
        groupId: gid,
        fromUser: uid,
        candidates: listMemberCandidates(deps, gid),
      });
      if (!r.ok) return { ok: false, error: r.error, reason: r.reason };
      return {
        ok: true,
        target: r.record.target,
        targetName: r.record.targetName,
        score: r.record.score,
        tier: r.record.tier,
        tierLabel: r.record.tierLabel,
        verdict: r.record.verdict,
        commonality: r.record.commonality,
        points: r.record.points,
        balance: r.balance,
      };
    },
    render(result) {
      if (!result.ok) return [{ type: 'text', text: '结缘：' + (result.error || result.reason || '失败') }];
      const lines = [
        '💞 结缘 · ' + result.tierLabel + '（' + result.score + '）',
        '对象：' + (result.targetName || result.target),
        result.verdict || '',
        result.commonality || '',
        '积分 +' + (result.points || 0) + (result.balance !== undefined ? '（余额 ' + result.balance + '）' : ''),
      ].filter(Boolean);
      return [{ type: 'text', text: lines.join('\n') }];
    },
  });
}
