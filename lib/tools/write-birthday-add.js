/**
 * write-birthday-add.js — 加一条生日（写工具）
 *
 * 权限：注册表里 birthday 是 `writable: owner` ⇒ 只有 ownerIds 里的人能写。
 * 冲突策略：同一天同名的记录已存在就直接报错，**不覆盖**。
 *
 * @module dsh-bnnbot/tools/write-birthday-add
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { addBirthday } from '../data/kinds/birthday.js';
import { getEntry } from '../data/registry.js';
import { canWrite, denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeWriteBirthdayAddTool(deps) {
  return defineTool({
    name: 'write_birthday_add',
    description: '给某个群的生日档加一条记录。写之前先确认这个人的生日，别猜。同名同日已存在会报错不覆盖。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      name: { type: 'string', required: true, description: '这个人的名字（用于文件名，≤40 字，不含路径分隔符）。' },
      month: { type: 'integer', required: true, description: '月 1-12。' },
      day: { type: 'integer', required: true, description: '日 1-31。' },
      openid: { type: 'string', description: '这个人的 openid（知道就填，不知道别编）。' },
      note: { type: 'string', description: '一句说明（比如「主人手动添加」），≤120 字。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid。权限按注册表 writable 判定。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          file: { type: 'string' },
          line: { type: 'string', description: '人类可读的一条，如 03-15 欣芷' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => [{ type: 'text', text: v.ok ? '已加入生日档：' + v.line : '没加成：' + (v.error || '未知原因') }],
    },
    async execute(args) {
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const entry = getEntry(deps.registry, 'kinds', 'birthday') || { writable: 'none' };
      // owner_or_self：主人随意；群友只能加「自己的」（openid 必须等于 requested_by）
      const verdict = canWrite({
        entry,
        requestedBy,
        ownerIds: (deps.config && deps.config.ownerIds) || [],
        ownerId: args.openid ? String(args.openid).trim() : '',
        action: 'add',
      });
      if (!verdict.allowed) return { ok: false, file: '', line: '', error: denyMessage(verdict) };

      const r = await addBirthday(deps, {
        groupId: args.group_id,
        name: args.name,
        month: args.month,
        day: args.day,
        openid: args.openid || '',
        note: args.note || '',
        by: '主人 ' + requestedBy.slice(0, 8),
      });
      return r.ok ? { ok: true, file: r.file, line: r.line } : { ok: false, file: '', line: '', error: r.error };
    },
  });
}
