/**
 * read-points.js — 读取积分（只读工具）
 *
 * 磁盘形状在 `data/kinds/points.js`，这里只做「参数 → 调用 → 投影」。
 *
 * @module dsh-bnnbot/tools/read-points
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readPoints } from '../data/kinds/points.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadPointsTool(deps) {
  return defineTool({
    name: 'read_points',
    description: '读取某个群友的积分余额与今日玩法状态。只读，不扣分不加分。不知道 user_id 时不要猜。',
    parameters: {
      user_id: {
        type: 'string',
        required: true,
        description: '群友 openid（32 位十六进制）。从消息上下文或群成员台账里取，不要编。',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true, description: '有没有这个人的积分记录' },
          name: { type: 'string', description: '记录里的昵称' },
          balance: { type: 'integer', description: '当前积分' },
          checkinTotalDays: { type: 'integer', description: '累计签到天数' },
          lastCheckinDate: { type: 'string', description: '上次签到日期 YYYY-MM-DD' },
          lastFortuneDate: { type: 'string', description: '上次抽签日期' },
          lastFortuneScore: { type: 'integer', description: '上次抽签得分' },
          note: { type: 'string', description: '补充说明（例如没有记录）' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: '没有这个人的积分记录。' }];
        const lines = [v.name + '：积分 ' + v.balance, '累计签到 ' + v.checkinTotalDays + ' 天'];
        if (v.lastFortuneDate) lines.push('上次抽签 ' + v.lastFortuneDate + ' 得 ' + v.lastFortuneScore + ' 分');
        return [{ type: 'text', text: lines.join('，') + '。' }];
      },
    },
    execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const r = readPoints(deps, userId);
      if (!r.found) return Promise.resolve({ found: false, note: '积分账本里没有 ' + userId });
      return Promise.resolve({
        found: true,
        name: r.name,
        balance: r.balance,
        checkinTotalDays: r.checkinTotalDays,
        lastCheckinDate: r.lastCheckinDate,
        lastFortuneDate: r.lastFortuneDate,
        lastFortuneScore: r.lastFortuneScore,
      });
    },
  });
}
