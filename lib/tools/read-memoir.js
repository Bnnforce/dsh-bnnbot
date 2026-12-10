/**
 * read-memoir.js — 让她讲这个群最近发生了什么（生成类，只读不写盘）
 *
 * @module dsh-bnnbot/tools/read-memoir
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { buildMemoir } from '../domain/memoir/index.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadMemoirTool(deps) {
  return defineTool({
    name: 'read_memoir',
    description: '生成一段「群回忆录」：按最近 N 天的群消息，让她用一段话讲这个群发生了什么。只读，不写盘。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      days: { type: 'integer', description: '回看天数，默认 7，上限 60。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          text: { type: 'string', description: '回忆录正文' },
          days: { type: 'integer', description: '实际回看天数' },
          messages: { type: 'integer', description: '用到多少条消息' },
          participants: { type: 'integer', description: '涉及多少人' },
          error: { type: 'string' },
        },
      },
    },
    async execute(args) {
      const gid = assertId(args.group_id, 'group_id');
      const r = await buildMemoir(deps, { groupId: gid, days: args.days });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        text: r.text,
        days: r.stats?.days,
        messages: r.stats?.messages,
        participants: r.stats?.participants,
      };
    },
    render(result) {
      if (!result.ok) return [{ type: 'text', text: '回忆录：' + (result.error || '生成失败') }];
      return [{ type: 'text', text: result.text }];
    },
  });
}
