/**
 * manage-tasks.js — 任务中心管理（查 / 跑 / 配）
 *
 * list 人人可用（面板和模型都能看）；run / configure 只有主人能调。
 *
 * @module dsh-bnnbot/tools/manage-tasks
 */

import { defineTool } from '@deepseek-ai/dsh-tools';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object, scheduler:object}} deps
 */
export function makeManageTasksTool(deps) {
  const ownerIds = new Set(((deps.config && deps.config.ownerIds) || []).map(String));
  const isOwner = (id) => ownerIds.size === 0 || ownerIds.has(String(id || ''));

  return defineTool({
    name: 'data_tasks',
    description: '任务中心：查看定时任务（周期/上次结果/下次时间）、立即执行、改开关或周期。run 与 configure 仅主人可用。',
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'list=查看；run=立即执行；configure=改开关/周期。',
      },
      requested_by: { type: 'string', required: true, description: '发起人 openid。' },
      id: { type: 'string', description: '任务 id（run / configure 时必填）。' },
      enabled: { type: 'boolean', description: 'configure 用：true 启用 / false 停用。' },
      every_ms: { type: 'integer', description: 'configure 用：周期（毫秒），不能小于任务下限。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          tasks: {
            type: 'array',
            description: '任务列表（list 时返回）',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {},
            },
          },
          result: { type: 'object', description: 'run 的结果', additionalProperties: true, properties: {} },
          error: { type: 'string' },
        },
      },
    },
    async execute(args) {
      const action = String(args.action || 'list');
      if (!isOwner(args.requested_by) && action !== 'list') {
        return { ok: false, error: '只有主人能操作任务中心' };
      }
      if (action === 'list') {
        return { ok: true, tasks: deps.scheduler.list() };
      }
      if (action === 'run') {
        const id = String(args.id || '');
        if (!id) return { ok: false, error: '需要 id' };
        const r = await deps.scheduler.runNow(id);
        return { ok: r.ok === true, result: r, error: r.ok ? undefined : (r.error || '执行失败') };
      }
      if (action === 'configure') {
        const id = String(args.id || '');
        if (!id) return { ok: false, error: '需要 id' };
        const patch = {};
        if (args.enabled !== undefined) patch.enabled = args.enabled === true;
        if (args.every_ms !== undefined) patch.everyMs = Number(args.every_ms);
        const r = deps.scheduler.configure(id, patch);
        return r.ok ? { ok: true, tasks: deps.scheduler.list() } : { ok: false, error: r.error };
      }
      return { ok: false, error: '未知 action：' + action };
    },
    render(result) {
      if (!result.ok) return [{ type: 'text', text: '任务中心：' + (result.error || '失败') }];
      if (result.tasks) {
        const lines = result.tasks.map((t) => '· ' + t.id + '（' + t.label + '）' + (t.enabled ? ' 每 ' + Math.round(t.everyMs / 60000) + ' 分' : ' 已停') + (t.lastResult ? ' · 上次 ' + t.lastResult : ''));
        return [{ type: 'text', text: '任务（' + result.tasks.length + '）\n' + lines.join('\n') }];
      }
      return [{ type: 'text', text: '任务 ' + (result.result?.id || '') + '：' + (result.result?.ok ? 'ok' : '失败') + (result.result?.detail ? ' · ' + result.result.detail : '') }];
    },
  });
}
