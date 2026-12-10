/**
 * read-slang.js — 读某群黑话本（只读）
 *
 * @module dsh-bnnbot/tools/read-slang
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readSlang, readCandidates } from '../domain/slang/index.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadSlangTool(deps) {
  return defineTool({
    name: 'read_slang',
    description: '读取某个群的群内黑话本：已确认的词与释义（会注入上下文的那份），以及待确认候选数。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      limit: { type: 'integer', description: '最多几条，默认 20，上限 40。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          total: { type: 'integer', description: '确认态总条数' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {},
            },
            description: '每条：word / definition / usage / source',
          },
          inline: { type: 'string', description: '可直接注入的单行文本' },
          candidates: { type: 'integer', description: '待确认候选数' },
          note: { type: 'string' },
        },
      },
    },
    execute(args) {
      const gid = assertId(args.group_id, 'group_id');
      const limit = Math.min(40, Math.max(1, Number(args.limit) || 20));
      const r = readSlang(deps, gid);
      const c = readCandidates(deps, gid);
      return {
        found: r.found,
        total: r.words.length,
        items: r.words.slice(0, limit).map((w) => ({
          word: w.word, definition: w.definition, usage: w.usage, source: w.source,
        })),
        inline: r.inline,
        candidates: c.count,
        note: r.note,
      };
    },
    render(result) {
      if (!result.found) return [{ type: 'text', text: '黑话本：' + (result.note || '空') }];
      const lines = result.items.map((x) => '· ' + x.word + (x.definition ? ' = ' + x.definition : ''));
      return [{ type: 'text', text: '黑话（' + result.total + '，候选 ' + result.candidates + '）\n' + lines.join('\n') }];
    },
  });
}
