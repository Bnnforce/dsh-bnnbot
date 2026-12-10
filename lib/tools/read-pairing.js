/**
 * read-pairing.js — 读结缘结果（只读工具）
 *
 * @module dsh-bnnbot/tools/read-pairing
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readPairing } from '../data/kinds/relations.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadPairingTool(deps) {
  return defineTool({
    name: 'read_pairing',
    description: '读取某个群某天的结缘结果（谁和谁、缘分分、档位、判词）。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid。' },
      date: { type: 'string', description: 'YYYY-MM-DD；不填=最近一天。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          date: { type: 'string' },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                from: { type: 'string', required: true },
                to: { type: 'string', required: true },
                toName: { type: 'string' },
                score: { type: 'integer', required: true },
                tier: { type: 'string' },
                tierLabel: { type: 'string' },
                verdict: { type: 'string' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_a, v) => {
        if (!v.found) return [{ type: 'text', text: v.note || '没有结缘记录。' }];
        const body = v.items.slice(0, 6).map((x) => (x.toName || x.to.slice(0, 6)) + ' ' + x.score + ' 分 ' + x.tierLabel).join('；');
        return [{ type: 'text', text: v.date + ' 结缘 ' + v.items.length + ' 对：' + body }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const r = readPairing(deps, groupId, args.date);
      return Promise.resolve({
        found: r.found,
        date: r.date,
        items: r.items,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
