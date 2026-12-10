/**
 * read-status.js — 状态总览（只读）
 *
 * @module dsh-bnnbot/tools/read-status
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { statusOf } from '../domain/misc/index.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeReadStatusTool(deps) {
  return defineTool({
    name: 'read_status',
    description: '状态总览：群数、积分账户数、有小传的人数、生日条数、当前情绪样本、数据根。',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {},
      },
    },
    execute() {
      return statusOf(deps);
    },
    render(result) {
      return [{ type: 'text', text: '群 ' + result.groups + ' 个 · 积分账户 ' + result.accounts + ' · 小传 ' + result.people + ' · 生日 ' + result.birthdayEntries + ' 条' }];
    },
  });
}
