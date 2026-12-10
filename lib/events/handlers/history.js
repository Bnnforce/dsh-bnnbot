/**
 * events/handlers/history.js — 消息事件 → 消息存档（纯追加）
 *
 * 形状：content/history/group_<gid>/<YYYY-MM-DD>.jsonl
 * 每行：{"id","s","n","t","k","x"}（与旧扩展包 msg-archive 一致）
 *
 * 只追加，不改不删；保留期由注册表的 retentionDays 管（365 天）。
 *
 * @module dsh-bnnbot/events/handlers/history
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { appendLine } from '../../data/io/write.js';
import { kindPath } from '../../data/registry.js';
import { dayKeyOf } from '../../persona/time.mjs';

// 日期键统一用 persona/time 的实现（同一套时区口径，别再造第三份）
export const dateKeyOf = (ms) => dayKeyOf(Number(ms) || Date.now());

/**
 * 造 handler。
 *
 * @param {{paths:object, registry:object, logger?:object}} deps
 * @returns {(payload:object)=>Promise<void>}
 */
export function createHistoryHandler(deps) {
  return async function onMessage(payload) {
    const dir = join(kindPath(deps.paths, deps.registry, 'history'), 'group_' + payload.groupId);
    const file = join(dir, dateKeyOf(payload.ts) + '.jsonl');
    const line = JSON.stringify({
      id: payload.msgId || '',
      s: payload.senderId,
      n: payload.senderName || '',
      t: Number(payload.ts) || Date.now(),
      k: payload.kind || 'text',
      x: String(payload.text || ''),
    });
    mkdirSync(dir, { recursive: true });
    const r = appendLine(file, line);
    if (!r.ok) throw new Error('写存档失败：' + (r.error || '未知'));
  };
}
