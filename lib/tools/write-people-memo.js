/**
 * write-people-memo.js — 写群友小传（写工具，仅主人）
 *
 * 三种动作：
 *   append    追加一句观察（去重 + 长度上限）—— 人写的
 *   summarize 从该人最近发言用 LLM 归纳（不写盘，先给人看）—— 机器写的
 *   replace   整篇替换（人工修订）
 *
 * 权限：注册表 people 是 writable=owner，这里用 policy.canWrite 判定（与其它写工具同一套）。
 *
 * @module dsh-bnnbot/tools/write-people-memo
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readPeople, writePeople } from '../data/kinds/people.js';
import { appendProfile, summarizeFromHistory, stripDatedItems } from '../domain/people/index.js';
import { getEntry } from '../data/registry.js';
import { canWrite } from '../data/policy.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeWritePeopleMemoTool(deps) {
  const can = (requestedBy) => canWrite({
    entry: getEntry(deps.registry, 'kinds', 'people') || { writable: 'none' },
    requestedBy,
    ownerIds: (deps.config && deps.config.ownerIds) || [],
    ownerId: '',
    action: 'update',
  });

  return defineTool({
    name: 'write_people_memo',
    description: '写群友小传：append=追加一句观察（去重）；summarize=按最近发言让模型归纳（只返回，不写盘）；replace=整篇替换。仅主人可用。',
    parameters: {
      action: { type: 'string', required: true, description: 'append / summarize / replace' },
      user_id: { type: 'string', required: true, description: '这个人 openid（32 位十六进制）。' },
      requested_by: { type: 'string', required: true, description: '发起人 openid（必须在 ownerIds 里）。' },
      text: { type: 'string', description: 'append / replace 用的正文。' },
      group_id: { type: 'string', description: 'summarize 用：从哪个群的历史里取发言。' },
      days: { type: 'integer', description: 'summarize 用：回看天数，默认 14，上限 30。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          changed: { type: 'boolean', description: '是否真的写了' },
          text: { type: 'string', description: '写后/归纳出的小传正文' },
          messages: { type: 'integer', description: 'summarize 用了多少条发言' },
          error: { type: 'string' },
        },
      },
    },
    async execute(args) {
      const action = String(args.action || '');
      const uid = assertId(args.user_id, 'user_id');
      const perm = can(args.requested_by);
      if (!perm.allowed) return { ok: false, error: perm.reason };
      assertId(args.requested_by, 'requested_by');

      if (action === 'append') {
        const r = appendProfile(deps, { userId: uid, text: args.text });
        return r.ok ? { ok: true, changed: r.changed, text: r.text } : { ok: false, error: r.error };
      }
      if (action === 'replace') {
        const body = stripDatedItems(args.text || '').trim();
        if (!body) return { ok: false, error: 'text 不能为空' };
        const w = writePeople(deps, uid, body);
        return w.ok ? { ok: true, changed: true, text: body } : { ok: false, error: w.error };
      }
      if (action === 'summarize') {
        const gid = assertId(args.group_id, 'group_id');
        const r = await summarizeFromHistory(deps, { userId: uid, groupId: gid, days: args.days });
        return r.ok ? { ok: true, changed: false, text: r.text, messages: r.messages } : { ok: false, error: r.error };
      }
      return { ok: false, error: '未知 action：' + action };
    },
    render(result) {
      if (!result.ok) return [{ type: 'text', text: '小传：' + (result.error || '失败') }];
      const head = result.changed ? '已写入小传' : '小传（未写盘）';
      return [{ type: 'text', text: head + '\n' + (result.text || '') }];
    },
  });
}
