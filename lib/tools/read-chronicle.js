/**
 * read-chronicle.js — 读取群史（只读工具）
 *
 * @module dsh-bnnbot/tools/read-chronicle
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readChronicle } from '../data/kinds/chronicle.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadChronicleTool(deps) {
  return defineTool({
    name: 'read_chronicle',
    description: '读取某个群的群史：一段人读的叙述 + 最近的结构化事件。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      recent_events: { type: 'integer', description: '要几条最近事件，默认 5，最多 20。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          groupId: { type: 'string', required: true },
          text: { type: 'string', description: '群史正文' },
          eventCount: { type: 'integer', description: 'events.jsonl 里的事件数' },
          recentEvents: {
            type: 'array',
            description: '最近几条事件',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                date: { type: 'string', required: true },
                msgCount: { type: 'integer', required: true },
                score: { type: 'integer' },
                participants: { type: 'integer', description: '参与人数' },
              },
            },
          },
          truncated: { type: 'boolean' },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (!v.found) return [{ type: 'text', text: '这个群还没有群史。' }];
        const head = v.text + (v.truncated ? '\n（已截断）' : '');
        const tail = v.eventCount
          ? '\n\n共 ' + v.eventCount + ' 个热聊事件，最近：' + v.recentEvents.map((e) => e.date + ' ' + e.msgCount + ' 条').join('；')
          : '';
        return [{ type: 'text', text: head + tail }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const r = readChronicle(deps, groupId, args.recent_events);
      return Promise.resolve({
        found: r.found,
        groupId: r.groupId,
        text: r.text,
        eventCount: r.eventCount,
        recentEvents: r.recentEvents,
        truncated: r.truncated,
        ...(r.note ? { note: r.note } : {}),
      });
    },
  });
}
