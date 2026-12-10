/**
 * write-birthday-remove.js — 删一条生日（写工具）
 *
 * 不是真删：移到 `archive/bak/birthday/<gid>/`，文件名带时间戳。
 * 权限同 add（owner）。
 *
 * @module dsh-bnnbot/tools/write-birthday-remove
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { birthdayFileName, removeBirthday } from '../data/kinds/birthday.js';
import { getEntry } from '../data/registry.js';
import { canWrite, denyMessage } from '../data/policy.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeWriteBirthdayRemoveTool(deps) {
  return defineTool({
    name: 'write_birthday_remove',
    description: '从生日档删掉一条记录。不真删，会移到归档目录，可以恢复。同一天可能有多个人，必须给名字。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      name: { type: 'string', required: true, description: '要删的那个人的名字（要和文件名里的一致）。' },
      month: { type: 'integer', required: true, description: '月 1-12。' },
      day: { type: 'integer', required: true, description: '日 1-31。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          archivedTo: { type: 'string', description: '移到哪儿了' },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => [{
        type: 'text',
        text: v.ok ? '已删除（归档到 ' + v.archivedTo + '，可恢复）' : '没删成：' + (v.error || '未知原因'),
      }],
    },
    async execute(args) {
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const entry = getEntry(deps.registry, 'kinds', 'birthday') || { writable: 'none' };
      // 删除只允许主人：owner_or_self 里 action=remove 不放宽
      const verdict = canWrite({
        entry,
        requestedBy,
        ownerIds: (deps.config && deps.config.ownerIds) || [],
        action: 'remove',
      });
      if (!verdict.allowed) return { ok: false, archivedTo: '', error: denyMessage(verdict) };

      let fileName;
      try {
        fileName = birthdayFileName(args.month, args.day, args.name);
      } catch (e) {
        return { ok: false, archivedTo: '', error: e instanceof Error ? e.message : String(e) };
      }
      const r = await removeBirthday(deps, { groupId: args.group_id, fileName });
      return r.ok ? { ok: true, archivedTo: r.archivedTo } : { ok: false, archivedTo: '', error: r.error };
    },
  });
}
