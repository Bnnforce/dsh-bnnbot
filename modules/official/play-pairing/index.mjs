export const meta = { id: 'play-pairing', name: '结缘', version: '1.0.0' };

export default {
  id: 'play-pairing',
  register(ctx) {
    ctx.tool({
      name: 'play_pairing', read: false,
      make: () => {
        const ownerIds = new Set(((ctx.config && ctx.config.ownerIds) || []).map(String));
        return ctx.defineTool({
          name: 'play_pairing',
          description: '抽一个本群群友结缘：加权随机（被抽中过的人权重低），出缘分值、档位与判词。一天可多次，积分每天最多 3 次。',
          parameters: {
            user_id: { type: 'string', required: true },
            group_id: { type: 'string', required: true },
            requested_by: { type: 'string', required: true },
          },
          output: {
            schema: { type: 'object', additionalProperties: false, properties: {
              ok: { type: 'boolean', required: true }, target: { type: 'string' }, targetName: { type: 'string' },
              score: { type: 'integer' }, tier: { type: 'string' }, tierLabel: { type: 'string' },
              verdict: { type: 'string' }, commonality: { type: 'string' },
              points: { type: 'integer' }, balance: { type: 'integer' },
              reason: { type: 'string' }, error: { type: 'string' },
            } },
            render: (r2) => {
              if (!r2.ok) return [{ type: 'text', text: '结缘：' + (r2.error || r2.reason || '失败') }];
              return [{ type: 'text', text: ['💞 结缘 · ' + r2.tierLabel + '（' + r2.score + '）', '对象：' + (r2.targetName || r2.target),
                r2.verdict || '', r2.commonality || '', '积分 +' + (r2.points || 0) + (r2.balance !== undefined ? '（余额 ' + r2.balance + '）' : '')].filter(Boolean).join('\n') }];
            },
          },
          async execute(args) {
            const uid = ctx.assertId(args.user_id, 'user_id');
            const gid = ctx.assertId(args.group_id, 'group_id');
            const by = ctx.assertId(args.requested_by, 'requested_by');
            if (by !== uid && ownerIds.size > 0 && !ownerIds.has(by)) return { ok: false, error: '只能给自己结缘' };
            const r = await ctx.pairing.draw({ groupId: gid, fromUser: uid, candidates: ctx.members.listCandidates(gid) });
            if (!r.ok) return { ok: false, error: r.error, reason: r.reason };
            return { ok: true, target: r.record.target, targetName: r.record.targetName, score: r.record.score,
              tier: r.record.tier, tierLabel: r.record.tierLabel, verdict: r.record.verdict,
              commonality: r.record.commonality, points: r.record.points, balance: r.balance };
          },
        });
      },
    });
  },
};
