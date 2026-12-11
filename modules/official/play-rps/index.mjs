export const meta = { id: 'play-rps', name: '猜拳', version: '1.0.0' };

export default {
  id: 'play-rps',
  register(ctx) {
    ctx.tool({
      name: 'play_rps', read: false,
      make: () => ctx.defineTool({
        name: 'play_rps',
        description: '和爱莉希雅猜拳。赢 +2 / 平 0 / 输 -1（不会扣成负数），每局都算一次玩法次数。',
        parameters: {
          user_id: { type: 'string', required: true },
          hand: { type: 'string', required: true, enum: ['石头', '剪刀', '布'] },
          requested_by: { type: 'string', required: true },
          name: { type: 'string' },
        },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: {
            ok: { type: 'boolean', required: true }, myHand: { type: 'string' }, botHand: { type: 'string' },
            result: { type: 'string' }, points: { type: 'integer' }, balance: { type: 'integer' },
            reason: { type: 'string' }, error: { type: 'string' },
          } },
          render: (_a, v) => {
            if (!v.ok) return [{ type: 'text', text: '猜拳失败：' + (v.error || v.reason || '未知原因') }];
            const w = v.result === 'win' ? '你赢了' : (v.result === 'tie' ? '平局' : '你输了');
            return [{ type: 'text', text: v.myHand + ' vs ' + v.botHand + ' → ' + w + '，积分 ' + (v.points > 0 ? '+' + v.points : String(v.points)) + '，余额 ' + v.balance }];
          },
        },
        async execute(args) {
          const userId = ctx.assertId(args.user_id, 'user_id');
          const requestedBy = ctx.assertId(args.requested_by, 'requested_by');
          const verdict = ctx.points.canPlaySelf(userId, requestedBy);
          if (!verdict.allowed) return { ok: false, error: ctx.policy.denyMessage(verdict) };
          const hand = String(args.hand || '');
          try {
            const mine = ctx.games.normalizeRps(hand);
            if (!mine) return { ok: false, myHand: hand, botHand: '', result: 'none', error: '出拳只认 石头 / 剪刀 / 布' };
            const theirs = ctx.games.pickBlindHand();
            const result = ctx.games.judgeRps(mine, theirs);
            const r = await ctx.points.fromRps({ openid: userId, result, name: args.name || '' });
            const points = Number(r.delta) || 0;
            if (!r.ok) return { ok: false, myHand: mine, botHand: theirs, result, points: 0, balance: r.balance || 0, reason: r.reason };
            return { ok: true, myHand: mine, botHand: theirs, result, points, balance: r.balance };
          } catch (e) { return { ok: false, myHand: hand, botHand: '', result: 'none', balance: 0, error: e instanceof Error ? e.message : String(e) }; }
        },
      }),
    });
  },
};
