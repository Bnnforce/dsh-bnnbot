/**
 * admin/audit — 管理操作审计（谁在面板上做了什么）
 *
 * 写 `logs/admin-audit.jsonl`，一行一条：
 *   {at, action, by, args, ok, detail}
 *
 * 为什么单独记：面板能改路径/开关任务，出了事要能查到「什么时候谁点的」。
 *
 * @module dsh-bnnbot/admin/audit
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { appendLine } from '../data/io/write.js';
import { readText } from '../data/io/read.js';
import { kindPath } from '../data/registry.js';

/** 参数脱敏：只留短字符串/number/bool，避免把长文本写进日志。 */
function slim(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  const s = String(v);
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
}

/**
 * 写一条审计。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{action:string, by?:string, args?:object, ok?:boolean, detail?:string}} rec
 * @returns {boolean} 是否写成功（失败不影响主流程）
 */
export function appendAudit(deps, rec) {
  try {
    const dir = auditDir(deps);
    mkdirSync(dir, { recursive: true });
    const args = {};
    for (const [k, v] of Object.entries(rec.args || {})) args[k] = slim(v);
    const line = JSON.stringify({
      at: Date.now(),
      action: String(rec.action || 'unknown').slice(0, 40),
      by: slim(rec.by || ''),
      args,
      ok: rec.ok !== false,
      detail: slim(rec.detail || ''),
    });
    const r = appendLine(join(dir, 'admin-audit.jsonl'), line);
    return r.ok === true;
  } catch {
    return false;
  }
}

/**
 * 读最近 N 条审计（新的在前）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {number} [limit]
 * @returns {Array<object>}
 */
export function readAudit(deps, limit = 50) {
  try {
    const dir = auditDir(deps);
    const text = readText(join(dir, 'admin-audit.jsonl'), '');
    const rows = [];
    for (const line of String(text).split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { rows.push(JSON.parse(t)); } catch { /* 坏行跳过 */ }
    }
    return rows.slice(-Math.max(1, Math.min(200, Number(limit) || 50))).reverse();
  } catch {
    return [];
  }
}


/** 审计目录（用 paths.logs，不靠相对拼接）。 */
function auditDir(deps) {
  return String((deps.paths && deps.paths.logs) || join(deps.paths.userData, 'logs'));
}
