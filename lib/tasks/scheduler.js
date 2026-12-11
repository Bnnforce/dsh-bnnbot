/**
 * tasks/scheduler.js — 任务调度器（插件内自驱动）
 *
 * 为什么自己调度：qqbot 的任务中心随扩展包一起停用，插件要有自己的定时能力。
 *
 * 设计要点：
 *   · **状态落盘**：`state/tasks.json` 记 lastRunAt / 最近结果 / 周期 / 开关，重启接着跑
 *   · **不抢跑**：启动时按 lastRunAt 算下次时间，不会重启就把所有任务立刻跑一遍
 *   · **失败隔离**：单任务抛错只记录，不影响别的任务
 *   · **可手动触发**：runNow(id)，面板/工具用
 *   · **可停**：stop() 清掉所有定时器（插件卸载时调）
 *
 * @module dsh-bnnbot/tasks/scheduler
 */

import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { readJson } from '../data/io/read.js';
import { writeJsonAtomic } from '../data/io/write.js';
import { fileEntryOf } from '../data/registry.js';
import { TASK_DEFS, taskDef as baseTaskDef } from './defs.js';

/** 最短允许周期（防手滑配成 1 毫秒）。 */
const HARD_MIN_EVERY_MS = 5_000;

/**
 * 调度器。
 *
 * @param {{paths:object, registry:object, logger?:object, config?:object}} deps
 * @param {{now?:()=>number, setTimeoutFn?:Function, clearTimeoutFn?:Function}} [opts]
 */
export function createScheduler(deps, opts = {}) {
  /** 外部模块注册的任务（不落 defs.js）。 */
  const EXTRA_DEFS = new Map();
  const allDefs = () => TASK_DEFS.concat(Array.from(EXTRA_DEFS.values()));
  const taskDef = (id) => baseTaskDef(id) || EXTRA_DEFS.get(String(id)) || null;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const setT = typeof opts.setTimeoutFn === 'function' ? opts.setTimeoutFn : setTimeout;
  const clearT = typeof opts.clearTimeoutFn === 'function' ? opts.clearTimeoutFn : clearTimeout;
  const logger = deps.logger || { info() {}, warn() {}, error() {} };
  const timers = new Map();
  const running = new Set();
  let started = false;

  /** 状态文件路径（注册表 tasksState）。 */
  function stateFile() {
    const { write } = fileEntryOf(deps, 'states', 'tasksState', { forWrite: true });
    if (write) return write;
    // 注册表没登记时退回固定位置，保证功能不哑
    return join(deps.paths.userData, 'state', 'tasks.json');
  }

  /** 读状态。 */
  function readState() {
    const file = stateFile();
    const raw = readJson(file, null);
    const tasks = raw && typeof raw.tasks === 'object' && raw.tasks ? raw.tasks : {};
    return { version: 1, tasks };
  }

  /** 写状态。 */
  function writeState(state) {
    const file = stateFile();
    mkdirSync(dirname(file), { recursive: true });
    return writeJsonAtomic(file, state);
  }

  /** 单个任务的生效配置。 */
  function confOf(state, id) {
    const def = taskDef(id);
    const saved = state.tasks[id] || {};
    const everyMs = Math.max(HARD_MIN_EVERY_MS, Number(saved.everyMs) || def.defaultEveryMs);
    return {
      enabled: saved.enabled !== false,
      everyMs,
      lastRunAt: Number(saved.lastRunAt) || 0,
      lastResult: saved.lastResult || null,
      history: Array.isArray(saved.history) ? saved.history : [],
      lastDetail: saved.lastDetail || '',
    };
  }

  /**
   * 列表（给工具/面板）。
   *
   * @returns {Array<object>}
   */
  function list() {
    const state = readState();
    const at = now();
    return allDefs().map((def) => {
      const c = confOf(state, def.id);
      return {
        id: def.id,
        label: def.label,
        enabled: c.enabled,
        everyMs: c.everyMs,
        lastRunAt: c.lastRunAt,
        lastResult: c.lastResult,
        lastDetail: c.lastDetail,
        nextAt: c.enabled ? (c.lastRunAt ? c.lastRunAt + c.everyMs : at) : 0,
        running: running.has(def.id),
        history: c.history.slice(0, 10),
        ownerOnly: def.ownerOnly === true,
      };
    });
  }

  /**
   * 立即跑一个任务（不影响定时）。
   *
   * @param {string} id
   * @returns {Promise<{ok:boolean, id:string, detail?:string, error?:string, ms?:number}>}
   */
  async function runNow(id) {
    const def = taskDef(id);
    if (!def) return { ok: false, id: String(id), error: '未知任务' };
    if (running.has(def.id)) return { ok: false, id: def.id, error: '正在跑，别催' };

    running.add(def.id);
    const t0 = now();
    let result;
    try {
      const r = await def.run(deps, { now: t0 });
      result = { ok: r?.ok !== false, detail: String(r?.detail || '') };
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : String(e) };
      logger.error?.('[任务 ' + def.id + '] 失败：' + result.error);
    } finally {
      running.delete(def.id);
    }

    // 状态：成功失败都记，避免失败任务被打成「没跑过」反复重试
    const state = readState();
    const c = confOf(state, def.id);
    const history = [
      { at: t0, ok: result.ok === true, detail: String(result.detail || result.error || '').slice(0, 200), ms: now() - t0 },
      ...c.history,
    ].slice(0, 20);
    state.tasks[def.id] = {
      enabled: c.enabled,
      everyMs: c.everyMs,
      lastRunAt: t0,
      lastResult: result.ok ? 'ok' : 'error',
      lastDetail: result.detail || result.error || '',
      history,
    };
    writeState(state);

    return { ...result, id: def.id, ms: now() - t0 };
  }

  /** 给一个任务排下一次。 */
  function schedule(id) {
    const state = readState();
    const c = confOf(state, id);
    if (!c.enabled) return;
    const at = now();
    const due = c.lastRunAt ? c.lastRunAt + c.everyMs : at;
    const delay = Math.max(1000, due - at);
    const timer = setT(async () => {
      timers.delete(id);
      await runNow(id);
      schedule(id);
    }, delay);
    if (timer && typeof timer.unref === 'function') timer.unref();
    timers.set(id, timer);
  }

  /** 启动。 */
  function start() {
    if (started) return { ok: true, already: true };
    started = true;
    for (const def of allDefs()) schedule(def.id);
    logger.debug?.('[任务] 调度器已启动：' + TASK_DEFS.map((d) => d.id).join(', '));
    return { ok: true, tasks: allDefs().length };
  }

  /** 停止。 */
  function stop() {
    for (const [id, timer] of timers) {
      try { clearT(timer); } catch { /* 忽略 */ }
      timers.delete(id);
    }
    started = false;
    return { ok: true };
  }

  /**
   * 改开关 / 周期（主人操作）。
   *
   * @param {string} id
   * @param {{enabled?:boolean, everyMs?:number}} patch
   * @returns {{ok:boolean, error?:string, task?:object}}
   */
  function configure(id, patch = {}) {
    const def = taskDef(id);
    if (!def) return { ok: false, error: '未知任务' };
    const state = readState();
    const c = confOf(state, def.id);
    const everyMs = patch.everyMs === undefined
      ? c.everyMs
      : Math.max(def.minEveryMs || HARD_MIN_EVERY_MS, Number(patch.everyMs) || 0);
    if (patch.everyMs !== undefined && !(Number(patch.everyMs) >= (def.minEveryMs || HARD_MIN_EVERY_MS))) {
      return { ok: false, error: '周期不能小于 ' + (def.minEveryMs || HARD_MIN_EVERY_MS) + ' 毫秒' };
    }
    state.tasks[def.id] = {
      enabled: patch.enabled === undefined ? c.enabled : patch.enabled !== false,
      everyMs,
      lastRunAt: c.lastRunAt,
      lastResult: c.lastResult,
      lastDetail: c.lastDetail,
      history: c.history,
    };
    writeState(state);
    // 重排
    const timer = timers.get(def.id);
    if (timer) { try { clearT(timer); } catch { /* 忽略 */ } timers.delete(def.id); }
    if (started) schedule(def.id);
    return { ok: true, task: list().find((t) => t.id === def.id) };
  }

  /**
   * 注册外部任务（模块用）。
   *
   * @param {{id:string, label?:string, everyMs?:number, run:Function}} def
   * @returns {{ok:boolean, error?:string}}
   */
  function add(def) {
    if (!def || !def.id || typeof def.run !== 'function') return { ok: false, error: '任务需要 id 与 run' };
    if (taskDef(def.id) || EXTRA_DEFS.has(def.id)) return { ok: false, error: '任务 id 重复：' + def.id };
    EXTRA_DEFS.set(def.id, { ...def, external: true });
    if (started) schedule(def.id);
    return { ok: true, id: def.id };
  }

  return { start, stop, list, runNow, configure, add, stateFile, isStarted: () => started };
}
