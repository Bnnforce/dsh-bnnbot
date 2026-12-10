/**
 * read-people.js — 读取群友小传（只读工具）
 *
 * @module dsh-bnnbot/tools/read-people
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readPeople } from '../data/kinds/people.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadPeopleTool(deps) {
  return defineTool({
    name: 'read_people',
    description: '读取某个群友的人物小传（她是怎么看这个人的）。只读。',
    parameters: {
      user_id: { type: 'string', required: true, description: '群友 openid（32 位十六进制）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          userId: { type: 'string', required: true },
          text: { type: 'string', description: '小传正文' },
          truncated: { type: 'boolean', description: '是否因过长被截断' },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: '还没有这个人的小传。' }];
        return [{ type: 'text', text: v.text + (v.truncated ? '\n（已截断）' : '') }];
      },
    },
    execute(args) {
      const userId = assertId(args.user_id, 'user_id');
      const r = readPeople(deps, userId);
      return Promise.resolve({
        found: r.found,
        userId: r.userId,
        text: r.text,
        truncated: r.truncated,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
