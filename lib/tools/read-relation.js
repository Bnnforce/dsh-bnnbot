/**
 * read-relation.js — 读关系（只读工具）
 *
 * @module dsh-bnnbot/tools/read-relation
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { relationsOf, readInteractions, scoreOf } from '../data/kinds/relations.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadRelationTool(deps) {
  return defineTool({
    name: 'read_relation',
    description: '读取某个群友的关系：关系分与等级（L0-L3）、临时态度、消息数，以及和其他人的互动亲密度。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid。' },
      user_id: { type: 'string', required: true, description: '要查的人 openid。' },
      limit: { type: 'integer', description: '最多几条，默认 10，上限 30。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          groupId: { type: 'string', required: true },
          tableSize: { type: 'integer', description: '这个群的关系表条数' },
          score: { type: 'integer', description: '关系分（-100..100）' },
          level: { type: 'string', description: '等级 L0(最亲)/L1/L2/L3(最冷)' },
          tag: { type: 'string', description: '关系标签文本' },
          tempAttitude: { type: 'string', description: '临时态度（可能为空）' },
          messageCount: { type: 'integer', description: '累计消息数' },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                peer: { type: 'string', required: true },
                closeness: { type: 'number', required: true },
                interactions: { type: 'integer', required: true },
                close: { type: 'boolean', required: true },
                sync: { type: 'number' },
                tension: { type: 'number' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_a, v) => {
        const head = v.level ? '关系分 ' + v.score + '（' + v.level + '）' + (v.tempAttitude ? '·临时态度 ' + v.tempAttitude : '') : '';
        if (!v.items.length) return [{ type: 'text', text: (head ? head + '。' : '') + '还没有和 TA 的互动记录。' }];
        const body = v.items.map((x) => (x.peer || '?').slice(0, 8) + ' 亲密 ' + x.closeness + ' / ' + x.interactions + ' 次').join('；');
        return [{ type: 'text', text: (head ? head + '。' : '') + '互动（表内 ' + v.tableSize + ' 条）：' + body }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const userId = assertId(args.user_id, 'user_id');
      const table = readInteractions(deps, groupId);
      const items = relationsOf(deps, groupId, userId, args.limit);
      const sc = scoreOf(deps, groupId, userId);
      return Promise.resolve({
        groupId,
        tableSize: Object.keys(table).length,
        score: sc.score,
        level: sc.level,
        tag: sc.tag,
        tempAttitude: sc.tempAttitude,
        messageCount: sc.messageCount,
        items,
        ...(items.length ? {} : { note: sc.found ? '关系分有记录，但没有互动行' : '没有相关记录' }),
      });
    },
  });
}
