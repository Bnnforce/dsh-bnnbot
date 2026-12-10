/**
 * admin/status — 状态中心与诊断（面板"状态"页）
 *
 * overview：一眼看清「数据 / 任务 / 模型 / 桥」是否正常
 * diagnose：逐项检查，给出可执行的修复建议（只读，不改任何东西）
 *
 * @module dsh-bnnbot/admin/status
 */

import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { TASK_DEFS } from '../tasks/defs.js';
import { readAudit } from './audit.js';
import { checkPaths } from './paths.js';
import { llmOf, routeFromConfig } from '../llm/index.js';
import { readMoodAxes } from '../data/kinds/mood.js';
import { probeWritable } from '../data/io/write.js';

const SECTIONS = ['kinds', 'configs', 'states', 'logs', 'caches'];

/**
 * 状态总览。
 *
 * @param {{paths:object, registry:object, config?:object, scheduler?:object, logger?:object, startedAt?:number, ctx?:object}} deps
 * @returns {object}
 */
export function overview(deps) {
  const root = deps.paths.userData;
  const counts = {};
  let entries = 0;
  let present = 0;
  for (const section of SECTIONS) {
    const box = (deps.registry && deps.registry[section]) || {};
    const n = Object.keys(box).length;
    counts[section] = n;
    entries += n;
    for (const e of Object.values(box)) {
      const p = String((e && e.path) || '');
      if (p && existsSync(join(root, p))) present += 1;
    }
  }

  const tasks = (() => {
    try {
      return deps.scheduler ? deps.scheduler.list() : [];
    } catch {
      return [];
    }
  })();
  const mood = (() => {
    try { return readMoodAxes(deps); } catch { return { found: false }; }
  })();

  return {
    plugin: {
      version: String((deps.config && deps.config.version) || ''),
      startedAt: Number(deps.startedAt) || 0,
      uptimeMs: deps.startedAt ? Date.now() - deps.startedAt : 0,
      dataRoot: root,
      readPrefer: String((deps.config && deps.config.readPrefer) || 'new'),
      enabled: !(deps.config && deps.config.enabled === false),
    },
    registry: { entries, present, missing: entries - present, sections: counts },
    tasks: {
      total: tasks.length,
      enabled: tasks.filter((t) => t.enabled).length,
      failed: tasks.filter((t) => t.lastResult === 'error').length,
      runningNow: tasks.filter((t) => t.running).length,
      schedulerStarted: deps.scheduler ? deps.scheduler.isStarted() === true : false,
      items: tasks.map((t) => ({
        id: t.id, label: t.label, enabled: t.enabled, everyMs: t.everyMs,
        lastRunAt: t.lastRunAt, lastResult: t.lastResult, lastDetail: t.lastDetail, nextAt: t.nextAt,
      })),
    },
    mood: mood.found ? { samples: mood.samples, updatedAt: mood.updatedAt, axes: mood.axes } : null,
    audit: readAudit(deps, 10),
    createdAt: Date.now(),
  };
}

/**
 * 诊断：逐项检查，不修改任何东西。
 *
 * @param {{paths:object, registry:object, config?:object, scheduler?:object, ctx?:object}} deps
 * @returns {{ok:boolean, items:Array<{id:string,label:string,ok:boolean,detail:string,hint?:string}>}}
 */
export function diagnose(deps) {
  const items = [];
  const add = (id, label, ok, detail, hint) => items.push({ id, label, ok: ok === true, detail: String(detail || ''), ...(hint ? { hint } : {}) });

  // ① 注册表
  const regOk = !!(deps.registry && deps.registry.version);
  add('registry', '注册表可读', regOk, regOk ? '条目 ' + SECTIONS.reduce((n, s) => n + Object.keys(deps.registry[s] || {}).length, 0) + ' 条' : '读不到 _registry.json', '检查 Bot/用户数据/_registry.json');

  // ② 路径一致性
  const chk = (() => { try { return checkPaths(deps); } catch (e) { return { ok: false, entries: 0, missing: [{ path: String(e && e.message) }], invalid: [] }; } })();
  add('paths', '数据路径一致', chk.ok, chk.ok ? '全部落盘' : ('缺 ' + chk.missing.length + ' 项 / 非法 ' + chk.invalid.length + ' 项'), '到「路径管理」查看缺失项');

  // ③ 数据根可写
  const writable = probeWritable(deps.paths.userData);
  add('writable', '数据根可写', writable, writable ? deps.paths.userData : '写入失败', '检查存储权限/空间');

  // ④ LLM
  const llm = llmOf(deps);
  const route = routeFromConfig(deps);
  add('llm', '模型可用', !!llm && !!route, llm ? (route ? route.provider + '/' + route.model : '有服务但无路由') : '没有 llm 服务', '检查 DSH 模型配置');

  // ⑤ 事件桥
  let bridge = false;
  try { bridge = !!globalThis[Symbol.for('bnnbot.events.v1')]; } catch { bridge = false; }
  add('bridge', '事件桥已挂', bridge, bridge ? '扩展包可投递事件' : '桥不存在（插件未启用？）');

  // ⑥ 调度器
  const started = deps.scheduler ? deps.scheduler.isStarted() === true : false;
  add('scheduler', '任务调度运行中', started, started ? '任务数 ' + TASK_DEFS.length : '未启动', '重启插件或检查任务中心');

  // ⑦ 任务状态文件
  let taskState = false;
  try {
    const f = deps.scheduler.stateFile();
    taskState = existsSync(f);
  } catch { taskState = false; }
  add('taskState', '任务状态已落盘', taskState, taskState ? 'state/tasks.json 存在' : '还没有 tasks.json（跑一次任务会生成）');

  // ⑧ 日志目录
  const logsDir = String((deps.paths && deps.paths.logs) || '');
  add('logs', '日志目录可用', !!(logsDir && existsSync(logsDir)), logsDir || '(无)');

  return { ok: items.every((x) => x.ok), items };
}

