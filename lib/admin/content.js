/**
 * admin/content — 面板「记忆数据」的增删改查
 *
 * 为什么放插件里：面板直接读写文件会绕开锁、权限、路径解析，
 * 最终数据会漂移。这里统一走注册表 + io 层。
 *
 * 能力：
 *   list(kind)                 列某数据集的所有条目
 *   read(kind, key)            读一条（文本/JSON）
 *   write(kind, key, text)     改一条（写前备份 + 校验格式）
 *   remove(kind, key)          软删到 archive/trash（可恢复）
 *   restore(kind, key)         从 trash 恢复最近一份
 *
 * 权限：只有注册表 writable=owner / owner_or_self 的数据集允许写；system 只读。
 *
 * @module dsh-bnnbot/admin/content
 */

import { join, normalize } from 'node:path';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { readText } from '../data/io/read.js';
import { writeTextAtomic, movePath, appendLine } from '../data/io/write.js';
import { readDir } from '../data/registry.js';
import { appendAudit } from './audit.js';

/** 允许编辑的文件后缀。 */
const ALLOW_EXT = /\.(md|markdown|json|jsonl|txt)$/i;
/** 单条读取/写入上限。 */
const MAX_BYTES = 512 * 1024;
/** 可写权限。 */
const WRITABLE = new Set(['owner', 'owner_or_self']);

/** 取 kind 条目（不存在返回 null）。 */
function kindOf(deps, kindId) {
  const k = (deps.registry && deps.registry.kinds && deps.registry.kinds[kindId]) || null;
  if (!k) return null;
  return k;
}

/** 是否可写。 */
function canWrite(k) {
  return !!k && WRITABLE.has(String(k.writable || ''));
}

/**
 * key 合法性：相对、无 ..、后缀白名单、长度受限。
 *
 * @param {string} key
 * @returns {{ok:boolean, error?:string}}
 */
export function validateKey(key) {
  const s = String(key || '').trim();
  if (!s) return { ok: false, error: 'key 不能为空' };
  if (s.length > 160) return { ok: false, error: 'key 太长' };
  if (s.startsWith('/') || /^[a-zA-Z]:/.test(s)) return { ok: false, error: '必须是相对路径' };
  const norm = normalize(s);
  if (norm.split(/[\\/]/).includes('..')) return { ok: false, error: '不能包含 ..' };
  if (!ALLOW_EXT.test(s)) return { ok: false, error: '只允许 .md/.json/.jsonl/.txt' };
  return { ok: true };
}

/** 递归列文件（最多 2 层）。 */
function walk(dir, base, depth, out) {
  let items;
  try { items = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    if (it.name.startsWith('.')) continue;
    const rel = base ? base + '/' + it.name : it.name;
    if (it.isDirectory()) {
      if (depth < 2) walk(join(dir, it.name), rel, depth + 1, out);
      continue;
    }
    if (!ALLOW_EXT.test(it.name)) continue;
    try {
      const st = statSync(join(dir, it.name));
      out.push({ key: rel, bytes: st.size, updatedAt: st.mtimeMs });
    } catch { /* 跳过 */ }
  }
  return out;
}

/**
 * 列条目。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} kindId
 * @returns {{ok:boolean, error?:string, kind?:string, label?:string, format?:string, writable?:boolean, entries?:Array<object>}}
 */
export function listContent(deps, kindId) {
  const k = kindOf(deps, kindId);
  if (!k) return { ok: false, error: '未知数据类别：' + kindId };
  const dir = readDir(deps, kindId);
  if (!existsSync(dir)) return { ok: true, kind: kindId, label: k.label, format: k.format, writable: canWrite(k), entries: [] };
  const entries = walk(dir, '', 0, []).sort((a, b) => b.updatedAt - a.updatedAt);
  return { ok: true, kind: kindId, label: k.label, format: k.format, writable: canWrite(k), entries };
}

/**
 * 读一条。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} kindId
 * @param {string} key
 * @returns {{ok:boolean, error?:string, text?:string, format?:string, truncated?:boolean, writable?:boolean}}
 */
export function readContent(deps, kindId, key) {
  const k = kindOf(deps, kindId);
  if (!k) return { ok: false, error: '未知数据类别：' + kindId };
  const v = validateKey(key);
  if (!v.ok) return { ok: false, error: v.error };
  const file = join(readDir(deps, kindId), key);
  if (!existsSync(file)) return { ok: false, error: '条目不存在：' + key };
  const st = statSync(file);
  if (st.isDirectory()) return { ok: false, error: '这是目录，不是条目' };
  if (st.size > MAX_BYTES) return { ok: false, error: '文件超过 ' + Math.round(MAX_BYTES / 1024) + 'KB，请用命令行处理' };
  const text = readText(file, '');
  return { ok: true, text, format: String(k.format || ''), writable: canWrite(k) };
}

/** 校验内容格式（按**文件后缀**判定；json 必须能解析，jsonl 每行必须是 JSON）。 */
function validateContent(key, text) {
  const f = String(key || '').toLowerCase();
  if (f.includes('jsonl')) {
    for (const line of String(text).split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { JSON.parse(t); } catch { return '第 ' + (String(text).split('\n').indexOf(line) + 1) + ' 行不是合法 JSON'; }
    }
    return '';
  }
  if (f.includes('json') || f.endsWith('json')) {
    try { JSON.parse(String(text || 'null')); } catch (e) { return 'JSON 不合法：' + (e instanceof Error ? e.message : String(e)); }
  }
  return '';
}

/**
 * 写一条（写前备份）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{kind:string, key:string, text:string, by?:string}} input
 * @returns {{ok:boolean, error?:string, backup?:string}}
 */
export function writeContent(deps, input) {
  const kindId = String(input.kind || '');
  const k = kindOf(deps, kindId);
  if (!k) return { ok: false, error: '未知数据类别：' + kindId };
  if (!canWrite(k)) return { ok: false, error: '这个数据集是系统生成的，只读' };
  const v = validateKey(input.key);
  if (!v.ok) return { ok: false, error: v.error };
  const text = String(input.text ?? '');
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) return { ok: false, error: '内容超过 512KB' };
  const bad = validateContent(input.key, text);
  if (bad) return { ok: false, error: bad };

  const dir = readDir(deps, kindId);
  const file = join(dir, input.key);
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(deps.paths.archive, 'bak', 'content', kindId, ts, input.key);
  if (existsSync(file)) {
    const mv = movePath(file, backup);
    if (!mv.ok) return { ok: false, error: '备份失败：' + mv.error };
  }
  const wr = writeTextAtomic(file, text);
  if (!wr.ok) return { ok: false, error: '写入失败：' + (wr.error || '未知') };
  appendAudit(deps, { action: 'content.write', by: input.by || 'panel', args: { kind: kindId, key: input.key, bytes: text.length }, ok: true, detail: 'backup=' + backup });
  return { ok: true, backup: existsSync(backup) ? backup : '' };
}

/**
 * 软删（移到 archive/trash，可恢复）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{kind:string, key:string, by?:string}} input
 * @returns {{ok:boolean, error?:string, trash?:string}}
 */
export function removeContent(deps, input) {
  const kindId = String(input.kind || '');
  const k = kindOf(deps, kindId);
  if (!k) return { ok: false, error: '未知数据类别：' + kindId };
  if (!canWrite(k)) return { ok: false, error: '这个数据集是系统生成的，只读' };
  const v = validateKey(input.key);
  if (!v.ok) return { ok: false, error: v.error };
  const file = join(readDir(deps, kindId), input.key);
  if (!existsSync(file)) return { ok: false, error: '条目不存在：' + input.key };
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const trash = join(deps.paths.archive, 'trash', 'content', kindId, ts, input.key);
  const mv = movePath(file, trash);
  if (!mv.ok) return { ok: false, error: '删除失败：' + mv.error };
  appendAudit(deps, { action: 'content.remove', by: input.by || 'panel', args: { kind: kindId, key: input.key }, ok: true, detail: 'trash=' + trash });
  return { ok: true, trash };
}

/**
 * 从 trash 恢复最近一份。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{kind:string, key:string, by?:string}} input
 * @returns {{ok:boolean, error?:string, restored?:string}}
 */
export function restoreContent(deps, input) {
  const kindId = String(input.kind || '');
  const k = kindOf(deps, kindId);
  if (!k) return { ok: false, error: '未知数据类别：' + kindId };
  if (!canWrite(k)) return { ok: false, error: '这个数据集是系统生成的，只读' };
  const v = validateKey(input.key);
  if (!v.ok) return { ok: false, error: v.error };
  const root = join(deps.paths.archive, 'trash', 'content', kindId);
  let stamps;
  try { stamps = readdirSync(root).sort().reverse(); } catch { return { ok: false, error: '没有可恢复的记录' }; }
  for (const ts of stamps) {
    const src = join(root, ts, input.key);
    if (!existsSync(src)) continue;
    const dst = join(readDir(deps, kindId), input.key);
    const mv = movePath(src, dst);
    if (!mv.ok) return { ok: false, error: '恢复失败：' + mv.error };
    appendAudit(deps, { action: 'content.restore', by: input.by || 'panel', args: { kind: kindId, key: input.key }, ok: true, detail: 'from=' + ts });
    return { ok: true, restored: dst };
  }
  return { ok: false, error: '没有找到该条目的备份' };
}
