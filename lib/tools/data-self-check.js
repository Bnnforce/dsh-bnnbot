/**
 * data-self-check.js — 自检：注册表 vs 磁盘（只读）
 *
 * @module dsh-bnnbot/tools/data-self-check
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { selfCheck } from '../domain/misc/index.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeDataSelfCheckTool(deps) {
  const ownerIds = new Set(((deps.config && deps.config.ownerIds) || []).map(String));
  return defineTool({
    name: 'read_self_check',
    description: '自检：对照注册表检查磁盘（登记了但没落盘、路径缺失）。只读，仅主人可用。',
    parameters: {
      requested_by: { type: 'string', required: true, description: '发起人 openid（必须在 ownerIds 里）。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          entries: { type: 'integer', description: '注册表条目数' },
          present: { type: 'integer', description: '已落盘条目数' },
          missing: { type: 'array', items: { type: 'object', additionalProperties: true, properties: {} }, description: '缺失项' },
          error: { type: 'string' },
        },
      },
    },
    execute(args) {
      assertId(args.requested_by, 'requested_by');
      if (ownerIds.size > 0 && !ownerIds.has(String(args.requested_by))) {
        return { ok: false, error: '只有主人能看自检' };
      }
      return selfCheck(deps);
    },
    render(result) {
      if (result.ok === false) return [{ type: 'text', text: '自检失败：' + (result.error || '') }];
      return [{ type: 'text', text: '自检：' + result.present + '/' + result.entries + ' 已落盘' + (result.missing.length ? '，缺 ' + result.missing.length + ' 项' : '') }];
    },
  });
}
