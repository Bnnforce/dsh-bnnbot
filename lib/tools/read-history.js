/**
 * read-history.js — 检索消息存档（只读工具）
 *
 * @module dsh-bnnbot/tools/read-history
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readHistory } from '../data/kinds/history.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadHistoryTool(deps) {
  return defineTool({
    name: 'read_history',
    description: '检索某个群某一天的消息存档。可按关键词过滤。只读，返回片段不是全量。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      date: { type: 'string', required: true, description: 'YYYY-MM-DD。' },
      keyword: { type: 'string', description: '只返回包含这个词的消息。' },
      limit: { type: 'integer', description: '最多返回几条，默认 30，上限 60。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          groupId: { type: 'string', required: true },
          date: { type: 'string', required: true },
          total: { type: 'integer', description: '这一天总条数' },
          matched: { type: 'integer', description: '命中关键词的条数' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                time: { type: 'string' },
                name: { type: 'string', required: true },
                kind: { type: 'string' },
                text: { type: 'string' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: v.date + ' 没有这个群的消息存档。' }];
        const head = v.date + '：' + v.total + ' 条' + (v.matched !== v.total ? '，命中 ' + v.matched + ' 条' : '') + '。';
        const body = v.items.map((i) => '[' + (i.time || '?') + '] ' + i.name + '：' + (i.text || '')).join('\n');
        return [{ type: 'text', text: head + '\n' + body }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const r = readHistory(deps, groupId, args.date, { keyword: args.keyword, limit: args.limit });
      return Promise.resolve({
        found: r.found,
        groupId: r.groupId,
        date: r.date,
        total: r.total,
        matched: r.matched,
        items: r.items,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
