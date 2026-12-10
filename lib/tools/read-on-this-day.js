/**
 * read-on-this-day.js — 去年今天（只读）
 *
 * @module dsh-bnnbot/tools/read-on-this-day
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { onThisDay } from '../domain/misc/index.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadOnThisDayTool(deps) {
  return defineTool({
    name: 'read_on_this_day',
    description: '去年今天：从长期存档里翻出同一个「月-日」的历史消息（只给内容与昵称，不给 openid）。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      limit: { type: 'integer', description: '最多几条，默认 20，上限 50。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          dates: { type: 'array', items: { type: 'string' }, description: '命中的日期' },
          items: {
            type: 'array',
            items: { type: 'object', additionalProperties: true, properties: {} },
            description: '每条：date / name / text',
          },
        },
      },
    },
    execute(args) {
      const gid = assertId(args.group_id, 'group_id');
      return onThisDay(deps, { groupId: gid, limit: args.limit });
    },
    render(result) {
      if (!result.found) return [{ type: 'text', text: '去年今天：没有找到同月同日的历史消息' }];
      const lines = result.items.slice(0, 10).map((x) => x.date + ' ' + x.name + '：' + x.text);
      return [{ type: 'text', text: '去年今天（' + result.dates.length + ' 天有记录）\n' + lines.join('\n') }];
    },
  });
}
