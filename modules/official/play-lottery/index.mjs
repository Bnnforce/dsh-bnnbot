export const meta = { id: 'play-lottery', name: '抽奖', version: '1.0.0' };

export default {
  id: 'play-lottery',
  register(ctx) {
    ctx.tool({
      name: 'play_lottery', read: false,
      make: () => {
        const ownerIds = new Set(((ctx.config && ctx.config.ownerIds) || []).map(String));
        return ctx.defineTool({
          name: 'play_lottery',
          description: '花 30 分抽一次奖：可能中一张图、返 5/25/80 分，或者没中。返回奖项与图片路径（发图由 QQ 侧做）。',
          parameters: {
            user_id: { type: 'string', required: true },
            requested_by: { type: 'string', required: true },
          },
          output: {
            schema: { type: 'object', additionalProperties: false, properties: {
              ok: { type: 'boolean', required: true }, prize: { type: 'string' }, label: { type: 'string' },
              text: { type: 'string' }, imagePath: { type: 'string' }, balance: { type: 'integer' },
              spent: { type: 'integer' }, refunded: { type: 'integer' }, reason: { type: 'string' }, error: { type: 'string' },
            } },
            render: (r2) => {
              if (!r2.ok) return [{ type: 'text', text: '抽奖：' + (r2.error || r2.reason || '失败') }];
              const lines = ['🎰 ' + r2.label, r2.text];
              if (r2.imagePath) lines.push('图片：' + r2.imagePath);
              if (r2.balance !== undefined) lines.push('余额 ' + r2.balance);
              return [{ type: 'text', text: lines.join('\n') }];
            },
          },
          async execute(args) {
            const uid = ctx.assertId(args.user_id, 'user_id');
            const by = ctx.assertId(args.requested_by, 'requested_by');
            if (by !== uid && ownerIds.size > 0 && !ownerIds.has(by)) return { ok: false, error: '只能给自己抽奖' };
            const r = await ctx.lottery.draw({ userId: uid });
            if (!r.ok) return { ok: false, reason: r.reason, balance: r.balance, error: r.text || '抽奖失败' };
            return { ok: true, prize: r.prize.key, label: r.prize.label, text: r.text, imagePath: r.imagePath || '',
              balance: r.balance, spent: r.spent, refunded: r.refunded };
          },
        });
      },
    });
  },
};
