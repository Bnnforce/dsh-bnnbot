/**
 * write-memory.js — 写入群记忆（写工具）
 *
 * 磁盘形状与追加逻辑在 `data/kinds/memory.js`；这里只管参数、权限、投影。
 *
 * @module dsh-bnnbot/tools/write-memory
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { appendMemory, toMemoryLine } from '../data/kinds/memory.js';
import { getEntry } from '../data/registry.js';
import { canWrite, denyMessage } from '../data/policy.js';
import { assertId, assertText } from '../shared/valid.js';

const MAX_LINE = 500;

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object, logger?:object}} deps
 */
export function makeWriteMemoryTool(deps) {
  return defineTool({
    name: 'write_memory',
    description: '往某个群的群记忆末尾追加一条记忆（带日期）。只追加，不覆盖不删除。写之前先想清楚这条值不值得长期记住。',
    parameters: {
      group_id: { type: 'string', required: true, description: '群 openid（32 位十六进制）。' },
      text: { type: 'string', required: true, description: '要记住的这一条，一句话，最多 500 字。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（谁让你记的）。权限按注册表的 writable 判定，不要编。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          file: { type: 'string', description: '写到了哪个文件' },
          line: { type: 'string', description: '实际写入的内容' },
          totalLines: { type: 'integer', description: '写完后文件行数' },
          error: { type: 'string' },
        },
      },
      render: (_args, v) => [{
        type: 'text',
        text: v.ok ? '已记入群记忆：' + v.line : '写入失败：' + (v.error || '未知原因'),
      }],
    },
    async execute(args) {
      const groupId = assertId(args.group_id, 'group_id');
      const requestedBy = assertId(args.requested_by, 'requested_by');
      const raw = assertText(args.text, 'text', MAX_LINE * 2);

      const entry = getEntry(deps.registry, 'kinds', 'memory') || { writable: 'none' };
      const verdict = canWrite({
        entry,
        requestedBy,
        ownerIds: (deps.config && deps.config.ownerIds) || [],
        action: 'append',
      });
      if (!verdict.allowed) {
        return { ok: false, file: '', line: '', totalLines: 0, error: denyMessage(verdict) };
      }

      const line = toMemoryLine(raw);
      if (!line) throw new Error('这条记忆是空的');

      const r = await appendMemory(deps, groupId, line);
      if (r.ok && deps.logger) deps.logger.debug('write_memory +1 ' + r.file);
      return r.ok
        ? { ok: true, file: r.file, line: r.line, totalLines: r.totalLines }
        : { ok: false, file: r.file, line: r.line, totalLines: 0, error: r.error };
    },
  });
}
