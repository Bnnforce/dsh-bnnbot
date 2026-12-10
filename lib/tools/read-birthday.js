/**
 * read-birthday.js — 读取生日（只读工具）
 *
 * 形状与解析在 `data/kinds/birthday.js`；这里只做参数、筛选、投影。
 *
 * @module dsh-bnnbot/tools/read-birthday
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { listBirthdaysDetailed } from '../data/kinds/birthday.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadBirthdayTool(deps) {
  return defineTool({
    name: 'read_birthday',
    description: '读取某个群的生日档，按日期排序。可以按月份筛，也可以按群友筛。只读。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      month: { type: 'integer', description: '只取这个月（1-12）。不填=全年。' },
      limit: { type: 'integer', description: '最多返回几条，默认 40，上限 200。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          groupId: { type: 'string', required: true },
          total: { type: 'integer', required: true, description: '这个群生日档总条数' },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                date: { type: 'string', required: true, description: 'MM-DD' },
                name: { type: 'string', required: true },
                openid: { type: 'string' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_args, v) => {
        if (v.total === 0) return [{ type: 'text', text: '这个群还没有生日档。' }];
        const head = '共产 ' + v.total + ' 条生日档，本次列出 ' + v.items.length + ' 条：';
        const body = v.items.map((x) => x.date + ' ' + x.name).join('；');
        return [{ type: 'text', text: head + body }];
      },
    },
    execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const all = listBirthdaysDetailed(deps, groupId);
      const month = Number.isFinite(Number(args.month)) && Number(args.month) > 0 ? Number(args.month) : 0;
      const limit = Math.min(Math.max(Number(args.limit) || 40, 1), 200);
      const pool = month ? all.filter((x) => x.month === month) : all;
      const items = pool.slice(0, limit).map((x) => ({
        date: x.mmdd,
        name: x.name,
        ...(x.openid ? { openid: x.openid } : {}),
      }));
      return Promise.resolve({
        groupId,
        total: all.length,
        items,
        ...(pool.length > items.length ? { note: '还有 ' + (pool.length - items.length) + ' 条未列出' } : {}),
      });
    },
  });
}
