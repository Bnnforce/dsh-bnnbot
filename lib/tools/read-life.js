/**
 * read-life.js — 读取生活流（只读工具）
 *
 * @module dsh-bnnbot/tools/read-life
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readLife } from '../data/kinds/life.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadLifeTool(deps) {
  return defineTool({
    name: 'read_life',
    description: '读取某个群最近的生活流（她今天做了什么、状态如何）。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      limit: { type: 'integer', description: '最多几条，默认 15，上限 40。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          groupId: { type: 'string', required: true },
          count: { type: 'integer', description: '今天总条数' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                hour: { type: 'integer', required: true },
                activity: { type: 'string', required: true },
                detail: { type: 'string' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: '这个群还没有生活流。' }];
        const body = v.items.map((i) => i.hour + ' 点 ' + i.activity + '：' + (i.detail || '')).join('\n');
        return [{ type: 'text', text: '今天 ' + v.count + ' 条生活记录：\n' + body }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const r = readLife(deps, groupId, args.limit);
      return Promise.resolve({
        found: r.found,
        groupId: r.groupId,
        count: r.count,
        items: r.items,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
