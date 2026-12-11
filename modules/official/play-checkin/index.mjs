export const meta = { id: 'play-checkin', name: '签到', version: '1.0.0' };

export default {
  id: 'play-checkin',
  register(ctx) {
    ctx.tool({
      name: 'play_checkin', read: false,
      make: () => ctx.defineTool({
        name: 'play_checkin',
        description: '每日签到领积分。每人每天一次，重复调用只会返回「今天已经签过了」。',
        parameters: {
          user_id: { type: 'string', required: true, description: '要签到的人 openid（32 位十六进制）。' },
          requested_by: { type: 'string', required: true, description: '发起人 openid（通常等于 user_id；替别人签不允许）。' },
          name: { type: 'string', description: '昵称（首次建档时记录，可选）。' },
        },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: {
            ok: { type: 'boolean', required: true },
            points: { type: 'integer' }, balance: { type: 'integer' }, totalDays: { type: 'integer' },
            reason: { type: 'string' }, error: { type: 'string' },
          } },
          render: (_a, v) => {
            if (v.ok) return [{ type: 'text', text: '签到成功：+' + v.points + ' 分，现在 ' + v.balance + ' 分，累计 ' + v.totalDays + ' 天。' }];
            if (v.reason === 'ALREADY') return [{ type: 'text', text: '今天已经签过了。' }];
            return [{ type: 'text', text: '签到失败：' + (v.error || v.reason || '未知原因') }];
          },
        },
        async execute(args) {
          const userId = ctx.assertId(args.user_id, 'user_id');
          const requestedBy = ctx.assertId(args.requested_by, 'requested_by');
          const verdict = ctx.points.canPlaySelf(userId, requestedBy);
          if (!verdict.allowed) return { ok: false, error: ctx.policy.denyMessage(verdict) };
          try {
            const r = await ctx.points.checkinRun({ openid: userId, name: args.name || '' });
            if (!r.ok) return { ok: false, reason: r.reason, balance: 0, points: 0, totalDays: 0 };
            return { ok: true, points: r.points, balance: r.balance, totalDays: r.totalDays };
          } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
        },
      }),
    });
  },
};
