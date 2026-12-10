/**
 * kinds/members.js — 群成员台账（数据层）
 *
 * 形状：content/members/<gid>.json
 *   { version:1, gid, members: { <uid>: { name, firstSeenAt, lastSeenAt, messageCount, left?, leftAt? } } }
 *
 * 读-改-写全程持锁（一条消息一次更新，必须防丢更新）。
 *
 * 为什么放 data 层：事件 handler、结缘候选、面板都要读它 —— 读写只能有一处。
 *
 * @module dsh-bnnbot/data/kinds/members
 */

import { join } from 'node:path';
import { listDirs } from '../io/read.js';
import { mkdirSync, readdirSync } from 'node:fs';
import { readJson } from '../io/read.js';
import { writeJsonAtomic } from '../io/write.js';
import { withLock } from '../io/lock.js';
import { kindPath, readDir } from '../registry.js';
import { assertId } from '../../shared/valid.js';

/**
 * 台账文件路径（写路径恒为新路径）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {string}
 */
export function membersFile(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  return join(kindPath(deps.paths, deps.registry, 'members'), gid + '.json');
}

/**
 * 读台账（不存在返回空结构）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {{version:number, gid:string, members:Record<string, object>}}
 */
export function readMembers(deps, groupId) {
  const gid = assertId(groupId, 'group_id');
  const raw = readJson(membersFile(deps, gid), null);
  if (!raw || typeof raw !== 'object') return { version: 1, gid, members: {} };
  return {
    version: 1,
    gid,
    members: raw.members && typeof raw.members === 'object' ? raw.members : {},
  };
}

/**
 * 台账事务：读 → 改 → 原子写（持锁）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {(data:object)=>void} mutator
 * @returns {Promise<void>}
 */
export async function updateMembers(deps, groupId, mutator) {
  const file = membersFile(deps, groupId);
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  await withLock(file, async () => {
    const data = readMembers(deps, groupId);
    mutator(data);
    const w = writeJsonAtomic(file, data);
    if (!w.ok) throw new Error('写成员台账失败：' + (w.error || '未知'));
  });
}

/**
 * 候选池（结缘等玩法用）：在群、有 openid 的成员。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {Array<{openid:string, name:string}>}
 */
export function listMemberCandidates(deps, groupId) {
  const { members } = readMembers(deps, groupId);
  const out = [];
  for (const [openid, m] of Object.entries(members)) {
    if (!openid || (m && m.left === true)) continue;
    out.push({ openid, name: String(m?.name || '') });
  }
  out.sort((a, b) => a.openid.localeCompare(b.openid));
  return out;
}

/**
 * 已知群列表（成员台账 ∪ 存档目录）。
 *
 * 任务中心用：只有出现过数据的群才需要跑生成任务。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {string[]}
 */
export function listKnownGroups(deps) {
  const out = new Set();
  // 台账：content/members/<gid>.json
  try {
    for (const f of listFilesSafe(membersDirPath(deps))) {
      if (f.endsWith('.json')) out.add(f.replace(/\.json$/, ''));
    }
  } catch { /* 忽略 */ }
  // 存档：content/history/group_<gid>/
  try {
    for (const d of listDirs(historyDirPath(deps))) {
      if (d.startsWith('group_')) out.add(d.slice('group_'.length));
    }
  } catch (e) {
    // 不静默：目录枚举失败说明注册表/路径不对，至少要能看见（调用方会拿到空列表）
    if (deps.logger && typeof deps.logger.warn === 'function') {
      deps.logger.warn('[members] 枚举已知群失败：' + (e instanceof Error ? e.message : String(e)));
    }
  }
  return [...out].sort();
}

/** 台账目录（写路径）。 */
function membersDirPath(deps) {
  return kindPath(deps.paths, deps.registry, 'members');
}

/** 存档目录（读路径，允许旧位置）。 */
function historyDirPath(deps) {
  return readDir(deps, 'history');
}

/** 安全列文件（失败返回空）。 */
function listFilesSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
