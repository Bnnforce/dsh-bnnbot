/**
 * kinds/slang.js — 黑话本（数据层）
 *
 * 形状：content/slang/<gid前8位>/黑话.md（已确认）与 候选.md（待审）
 * 格式严格：`## 词` + `- 释义：…` / `- 用法：…` / `- 出处：…`
 *
 * 解析与渲染是纯函数（domain/slang/parse.js），本文件只管路径与读写。
 *
 * @module dsh-bnnbot/data/kinds/slang
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readText } from '../io/read.js';
import { writeTextAtomic } from '../io/write.js';
import { kindPath } from '../registry.js';
import { assertId } from '../../shared/valid.js';

/** 确认态文件名。 */
export const CONFIRMED_FILE = '黑话.md';
/** 候选态文件名。 */
export const CANDIDATES_FILE = '候选.md';

/**
 * 某群的黑话目录（注册表 kind = slang，子目录取 gid 前 8 位）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function slangDir(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  return join(kindPath(deps.paths, deps.registry, 'slang'), gid.slice(0, 8));
}

/**
 * 读确认态正文。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function readConfirmedText(deps, groupId) {
  return readText(join(slangDir(deps, groupId), CONFIRMED_FILE));
}

/**
 * 读候选态正文。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function readCandidatesText(deps, groupId) {
  return readText(join(slangDir(deps, groupId), CANDIDATES_FILE));
}

/**
 * 写候选态（原子写）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} text
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeCandidatesText(deps, groupId, text) {
  const dir = slangDir(deps, groupId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, CANDIDATES_FILE);
  const w = writeTextAtomic(file, String(text || ''));
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}

/**
 * 写确认态（原子写）。供「确认/删除黑话」用。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} text
 * @returns {{ok:boolean, path?:string, error?:string}}
 */
export function writeConfirmedText(deps, groupId, text) {
  const dir = slangDir(deps, groupId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, CONFIRMED_FILE);
  const w = writeTextAtomic(file, String(text || ''));
  return w.ok ? { ok: true, path: file } : { ok: false, error: w.error };
}
