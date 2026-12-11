export const meta = { id: 'play-dice', name: '掷骰子', version: '1.0.0' };

export default {
  id: 'play-dice',
  register(ctx) {
    ctx.tool({
      name: 'play_dice', read: false,
      make: () => ctx.defineTool({
        name: 'play_dice',
        description: '掷骰子，支持 2d6 / d20 / 3d10+2，不填默认 1d6。有分成功能，但每天每玩法限次数。',
        parameters: {
          user_id: { type: 'string', required: true },
          requested_by: { type: 'string', required: true },
          expr: { type: 'string' },
          name: { type: 'string' },
        },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: {
            ok: { type: 'boolean', required: true }, label: { type: 'string' },
            rolls: { type: 'array', items: { type: 'integer' } }, total: { type: 'integer' },
            points: { type: 'integer' }, balance: { type: 'integer' }, reason: { type: 'string' }, error: { type: 'string' },
          } },
          render: (_a, v) => {
            if (!v.ok) return [{ type: 'text', text: '掷骰失败：' + (v.error || v.reason || '未知原因') }];
            return [{ type: 'text', text: v.label + ' = ' + v.total + '（' + (v.rolls || []).join('+') + '），积分 ' + (v.points > 0 ? '+' + v.points : String(v.points)) + '，余额 ' + v.balance }];
          },
        },
        async execute(args) {
          const userId = ctx.assertId(args.user_id, 'user_id');
          const requestedBy = ctx.assertId(args.requested_by, 'requested_by');
          const verdict = ctx.points.canPlaySelf(userId, requestedBy);
          if (!verdict.allowed) return { ok: false, error: ctx.policy.denyMessage(verdict) };
          try {
            const data = ctx.games.rollDiceData(String(args.expr || '1d6'));
            if (!data || data.invalid) return { ok: false, label: String(args.expr || ''), rolls: [], total: 0, error: '表达式不对，试试 2d6 / d20 / 3d10+2' };
            const r = await ctx.points.fromPlay({ openid: userId, name: args.name || '', gameId: 'dice' });
            return { ok: Boolean(r.ok), label: data.label, rolls: data.rolls, total: data.total,
              points: Number(r.delta) || 0, balance: Number(r.balance) || 0, ...(r.ok ? {} : { reason: r.reason }) };
          } catch (e) { return { ok: false, label: '', rolls: [], total: 0, error: e instanceof Error ? e.message : String(e) }; }
        },
      }),
    });
  },
};
