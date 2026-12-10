/**
 * read-members.js — 群成员台账（只读）
 *
 * @module dsh-bnnbot/tools/read-members
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readMembers } from '../data/kinds/members.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadMembersTool(deps) {
  return defineTool({
    name: 'read_members',
    description: '读取某个群的成员台账：谁在群里、消息数多少、最后活跃时间。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      limit: { type: 'integer', description: '最多返回几条，默认 30，上限 100。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          total: { type: 'integer', description: '台账里的人数' },
          items: {
            type: 'array',
            items: { type: 'object', additionalProperties: true, properties: {} },
            description: '每条：openid / name / messageCount / lastSeenAt',
          },
          note: { type: 'string' },
        },
      },
    },
    execute(args) {
      const gid = assertId(args.group_id, 'group_id');
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const data = readMembers(deps, gid);
      const all = Object.entries(data.members || {}).map(([openid, m]) => ({
        openid,
        name: String((m && m.name) || ''),
        messageCount: Number((m && m.messageCount) || 0),
        lastSeenAt: Number((m && m.lastSeenAt) || 0),
        left: m && m.left === true,
      }));
      const inGroup = all.filter((x) => !x.left).sort((a, b) => b.messageCount - a.messageCount);
      return {
        found: all.length > 0,
        total: inGroup.length,
        items: inGroup.slice(0, limit),
        note: all.length === 0 ? '这个群还没有成员台账（发消息后才会积累）' : undefined,
      };
    },
    render(result) {
      if (!result.found) return [{ type: 'text', text: '成员台账：' + (result.note || '空') }];
      const lines = result.items.map((x) => '· ' + (x.name || x.openid.slice(0, 8)) + '（' + x.messageCount + ' 条）');
      return [{ type: 'text', text: '群成员（' + result.total + '）\n' + lines.join('\n') }];
    },
  });
}
