/**
 * read-taste.js — 人生清单（只读）
 *
 * @module dsh-bnnbot/tools/read-taste
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readTaste } from '../data/kinds/taste.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadTasteTool(deps) {
  return defineTool({
    name: 'read_taste',
    description: '读取她的人生清单（喜欢/讨厌什么、习惯），按分类列出条目。只读。',
    parameters: {
      persona: { type: 'string', description: '角色名（多个角色时指定）；不填用当前角色。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean', required: true },
          persona: { type: 'string' },
          sections: {
            type: 'array',
            items: { type: 'object', additionalProperties: true, properties: {} },
            description: '每节：title / items',
          },
          note: { type: 'string' },
        },
      },
    },
    execute(args) {
      const r = readTaste(deps, { persona: args.persona });
      return { found: r.found, persona: r.persona, sections: r.sections, note: r.note };
    },
    render(result) {
      if (!result.found) return [{ type: 'text', text: '人生清单：' + (result.note || '空') }];
      const lines = [];
      for (const s of result.sections || []) {
        if (!s.items || !s.items.length) continue;
        lines.push('【' + s.title + '】');
        for (const it of s.items.slice(0, 10)) lines.push('· ' + it);
      }
      return [{ type: 'text', text: (result.persona || '她') + ' 的人生清单\n' + lines.join('\n') }];
    },
  });
}
