/**
 * read-diary.js — 读取日记（只读工具）
 *
 * @module dsh-bnnbot/tools/read-diary
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readDiary } from '../data/kinds/diary.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadDiaryTool(deps) {
  return defineTool({
    name: 'read_diary',
    description: '读取某个群的日记。不给日期就返回最近一篇。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      date: { type: 'string', description: 'YYYY-MM-DD；不填=最近一篇。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          groupId: { type: 'string', required: true },
          date: { type: 'string', description: '实际读到哪一天' },
          text: { type: 'string' },
          availableDays: { type: 'integer', description: '这个群一共写了几天' },
          truncated: { type: 'boolean' },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: '这个群还没有日记。' }];
        return [{ type: 'text', text: v.date + ' 的日记：\n' + v.text + (v.truncated ? '\n（已截断）' : '') }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const r = readDiary(deps, groupId, args.date);
      return Promise.resolve({
        found: r.found,
        groupId: r.groupId,
        date: r.date,
        text: r.text,
        availableDays: r.availableDays,
        truncated: r.truncated,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
