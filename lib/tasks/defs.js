/**
 * tasks/defs.js — 任务清单（唯一注册处）
 *
 * 加一个任务 = 加一条 + 写一个 run 函数。
 * 定时由 scheduler 统一驱动，任务本身不管调度。
 *
 * 每个任务：
 *   id            稳定标识（写进状态文件，改名等于丢历史）
 *   label         人读名称（面板显示）
 *   defaultEveryMs 默认周期
 *   minEveryMs    最短周期（防止配错把自己跑崩）
 *   ownerOnly     是否只有主人能手动触发
 *   run(deps, info) → {ok, detail}
 *
 * @module dsh-bnnbot/tasks/defs
 */

import { cleanup, scan } from '../data/maintenance.js';
import { refreshGroup } from '../domain/chronicle/index.js';
import { generateDiary } from '../domain/diary/index.js';
import { tickGroup } from '../domain/life/index.js';
import { readLife } from '../data/kinds/life.js';
import { listKnownGroups } from '../data/kinds/members.js';
import { dayKeyOf } from '../persona/time.mjs';

/** 一天。 */
const DAY = 86_400_000;

/**
 * 清理过期日志与缓存（移到 archive/trash，可恢复）。
 *
 * @param {object} deps
 * @returns {Promise<{ok:boolean, detail:string}>}
 */
async function runMemoryGc(deps) {
  const r = cleanup(deps, { apply: true });
  return {
    ok: r.ok !== false,
    detail: '扫描 ' + (r.scanned || 0) + ' 个文件，过期 ' + (r.expiredFiles || 0) + '，移走 ' + (r.moved || 0),
  };
}

/**
 * 只统计不清理（面板上一眼看出「攒了多少」）。
 *
 * @param {object} deps
 * @returns {Promise<{ok:boolean, detail:string}>}
 */
async function runStorageScan(deps) {
  const r = scan(deps, Date.now());
  return { ok: true, detail: '扫描 ' + (r.scanned || 0) + ' 个文件，' + Math.round((r.totalBytes || 0) / 1024) + ' KB' };
}

/** 群史：补事件 + 有新事件时重写叙述。 */
async function runChronicle(deps) {
  const now = Date.now();
  const groups = listKnownGroups(deps);
  let added = 0;
  let failed = 0;
  for (const gid of groups) {
    const r = await refreshGroup(deps, { groupId: gid, dates: [dayKeyOf(now - 86_400_000), dayKeyOf(now)], now });
    if (!r.ok) failed += 1;
    added += Number(r.added) || 0;
  }
  return { ok: failed === 0, detail: groups.length + ' 个群，新增 ' + added + ' 场' + (failed ? '，失败 ' + failed : '') };
}

/** 日记：给每个群补写昨天的日记（已存在的不覆盖）。 */
async function runDiary(deps) {
  const now = Date.now();
  const date = dayKeyOf(now - 86_400_000);
  const groups = listKnownGroups(deps);
  let written = 0;
  let skipped = 0;
  for (const gid of groups) {
    const r = await generateDiary(deps, { groupId: gid, date, now });
    if (r.ok) written += 1;
    else skipped += 1;
  }
  return { ok: true, detail: '写 ' + written + ' 篇，跳过 ' + skipped + ' 个群（' + date + '）' };
}

/** 生活流：给今天说过话的群各记一条。 */
async function runLife(deps) {
  const now = Date.now();
  const groups = listKnownGroups(deps);
  let wrote = 0;
  let skipped = 0;
  for (const gid of groups) {
    let recentKinds = [];
    try {
      const r = readLife(deps, gid, 5);
      recentKinds = (r.items || []).map((x) => x.activity).filter(Boolean);
    } catch { /* 没有历史就当空的 */ }
    const r = tickGroup(deps, { groupId: gid, now, recentKinds });
    if (r.ok) wrote += 1;
    else skipped += 1;
  }
  return { ok: true, detail: '写 ' + wrote + ' 个群，跳过 ' + skipped };
}

export const TASK_DEFS = Object.freeze([
  {
    id: 'memory_gc',
    label: '清理过期日志与缓存',
    defaultEveryMs: 7 * DAY,
    minEveryMs: 3_600_000,
    ownerOnly: true,
    run: runMemoryGc,
  },
  {
    id: 'chronicle',
    label: '群史（补事件 + 重写叙述）',
    defaultEveryMs: 6 * 3_600_000,
    minEveryMs: 600_000,
    ownerOnly: false,
    run: runChronicle,
  },
  {
    id: 'diary',
    label: '日记（补齐前一天）',
    defaultEveryMs: DAY,
    minEveryMs: 3_600_000,
    ownerOnly: false,
    run: runDiary,
  },
  {
    id: 'life',
    label: '生活流（每小时一条）',
    defaultEveryMs: 3_600_000,
    minEveryMs: 600_000,
    ownerOnly: false,
    run: runLife,
  },
  {
    id: 'storage_scan',
    label: '数据占用巡检',
    defaultEveryMs: DAY,
    minEveryMs: 600_000,
    ownerOnly: false,
    run: runStorageScan,
  },
]);

/** 任务 id 列表。 */
export const TASK_IDS = Object.freeze(TASK_DEFS.map((t) => t.id));

/**
 * 按 id 取任务定义。
 *
 * @param {string} id
 * @returns {object|null}
 */
export function taskDef(id) {
  return TASK_DEFS.find((t) => t.id === String(id || '')) || null;
}
