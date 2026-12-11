export const meta = { id: 'play-fortune', name: '抽签', version: '1.0.0' };

export default {
  id: 'play-fortune',
  register(ctx) {
    ctx.tool({
      name: 'play_fortune', read: false,
      make: () => ctx.defineTool({
        name: 'play_fortune',
        description: '每日抽签。每人每天一次，结果由「日期+openid」固定，重刷也是同一支签。',
        parameters: {
          user_id: { type: 'string', required: true },
          requested_by: { type: 'string', required: true },
          name: { type: 'string' },
        },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: {
            ok: { type: 'boolean', required: true }, tier: { type: 'string' }, score: { type: 'integer' },
            line: { type: 'string' }, points: { type: 'integer' }, balance: { type: 'integer' },
            reason: { type: 'string' }, error: { type: 'string' },
          } },
          render: (_a, v) => {
            if (v.ok) return [{ type: 'text', text: '今日签：' + v.tier + '（' + v.score + '/10）' + (v.line ? '——' + v.line : '') + '，+' + v.points + ' 分，余额 ' + v.balance + '。' }];
            if (v.reason === 'ALREADY') return [{ type: 'text', text: '今天已经抽过了。' }];
            return [{ type: 'text', text: '抽签失败：' + (v.error || v.reason || '未知原因') }];
          },
        },
        async execute(args) {
          const userId = ctx.assertId(args.user_id, 'user_id');
          const requestedBy = ctx.assertId(args.requested_by, 'requested_by');
          const verdict = ctx.points.canPlaySelf(userId, requestedBy);
          if (!verdict.allowed) return { ok: false, error: ctx.policy.denyMessage(verdict) };
          try {
            const dateKey = ctx.games.fortuneDateKey(Date.now());
            const drawn = ctx.games.drawFortune({ seed: dateKey + '|' + userId });
            const r = await ctx.points.fromFortune({ openid: userId, score: drawn.score, dateKey, name: args.name || '' });
            if (!r.ok) return { ok: false, reason: r.reason, tier: drawn.tier.label, score: drawn.score, line: drawn.line, points: 0, balance: 0 };
            return { ok: true, tier: drawn.tier.label, score: drawn.score, line: drawn.line, points: r.points, balance: r.balance };
          } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
        },
      }),
    });
  },
};
