/**
 * modules/loader — 加载并执行外部模块
 *
 * ⚠️ 安全边界：JS 模块就是可执行代码，**无法沙箱化**。
 *    策略 = 手动放置 + 显式启用 + 单模块失败隔离 + 不给文件系统。
 *
 * 模块拿到受限 ctx：kind/tool/task/cap/on/points/rng/asset/logger。
 * 拿不到：node:fs、process、网络、cordis 上下文。
 *
 * @module dsh-bnnbot/modules/loader
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanModules } from './scan.js';
import { isEnabled } from './state.js';

/** 已加载模块（id → meta）。 */
const LOADED = new Map();

/**
 * 默认随机源（模块可传自己的 rng 覆盖，测试用）。
 *
 * @returns {object}
 */
function defaultRng() {
  return {
    int: (a, b) => a + Math.floor(Math.random() * (b - a + 1)),
    pick: (list) => (list && list.length ? list[Math.floor(Math.random() * list.length)] : null),
    weighted: (pairs) => {
      const total = (pairs || []).reduce((s, p) => s + Number(p[1] || 0), 0);
      if (!total) return null;
      let r = Math.random() * total;
      for (const [v, w] of pairs) { r -= Number(w || 0); if (r <= 0) return v; }
      return pairs[pairs.length - 1][0];
    },
  };
}

/**
 * 造受限 ctx。
 *
 * @param {{deps:object, meta:object, hooks:object}} p
 * @returns {object}
 */
export function makeCtx({ deps, meta, hooks }) {
  const log = (level) => (msg) => {
    try { deps.logger?.[level]?.('[模块 ' + meta.id + '] ' + String(msg)); } catch { /* ignore */ }
  };
  const owned = { tools: [], tasks: [], caps: [], events: [] };

  return {
    id: meta.id,
    version: meta.version,
    logger: { info: log('info'), warn: log('warn'), error: log('error'), debug: log('debug') },

    /** 声明数据类（写进内存注册表；持久化由面板/迁移脚本负责）。 */
    kind(spec) {
      const s = spec || {};
      if (!s.id || !s.path) throw new Error('kind 需要 id 与 path');
      if (s.path.startsWith('/') || s.path.includes('..')) throw new Error('kind.path 必须是相对路径');
      const reg = deps.registry;
      if (reg.kinds[s.id]) {
        if (String(reg.kinds[s.id].writer || '').startsWith('module:')) throw new Error('kind 已被其他模块占用：' + s.id);
        throw new Error('kind 与内置冲突：' + s.id);
      }
      reg.kinds[s.id] = {
        label: String(s.label || s.id),
        path: String(s.path),
        format: String(s.format || 'markdown'),
        scope: String(s.scope || 'global'),
        writer: 'module:' + meta.id,
        readable: true,
        writable: String(s.writable || 'owner'),
        legacy: null,
        retentionDays: s.retentionDays || null,
      };
      return reg.kinds[s.id];
    },

    /** 注册工具。 */
    tool(spec) {
      if (!spec || !spec.name || typeof spec.make !== 'function') throw new Error('tool 需要 name 与 make');
      if (hooks.hasTool(spec.name)) throw new Error('工具重名：' + spec.name);
      hooks.registerTool(spec.make, { write: spec.read !== true, module: meta.id });
      owned.tools.push(spec.name);
      return { name: spec.name };
    },

    /** 注册定时任务。 */
    task(spec) {
      if (!spec || !spec.id || typeof spec.run !== 'function') throw new Error('task 需要 id 与 run');
      hooks.registerTask({ id: spec.id, label: spec.label || spec.id, everyMs: Number(spec.everyMs) || 3600000, run: spec.run, module: meta.id });
      owned.tasks.push(spec.id);
      return { id: spec.id };
    },

    /** 注册事件监听。 */
    on(type, fn) {
      hooks.registerEvent(String(type), fn, meta.id);
      owned.events.push(String(type));
      return { type };
    },

    /** 注册能力（扩展包可通过 caps 调）。 */
    cap(name, fn) {
      hooks.registerCap(String(name), fn, meta.id);
      owned.caps.push(String(name));
      return { name };
    },

    /** 读静态资源（只读，限制在模块目录内）。 */
    asset(name) {
      try {
        const base = meta.form === 'dir' ? meta.path : join(meta.path, '..');
        const safe = String(name).replace(/\.\./g, '').replace(/^\/+/, '');
        const f = join(base, 'assets', safe);
        return existsSync(f) ? readFileSync(f, 'utf8') : '';
      } catch { return ''; }
    },

    /** 积分：只给接口（账本在主插件，模块拿不到裸文件）。 */
    points: hooks.points || {},

    /** 工具定义器（模块不用自己 import）。 */
    defineTool: hooks.defineTool,

    /** 玩法原语（骰子/猜拳/抽签算法，属基础设施）。 */
    games: hooks.games || {},

    /** 抽奖领域（奖品池/抽取）。 */
    lottery: hooks.lottery || {},

    /** 结缘领域（候选池/加权/判词）。 */
    pairing: hooks.pairing || {},

    /** 数据权限（denyMessage）。 */
    policy: hooks.policy || {},

    /** id 校验。 */
    assertId: hooks.assertId || ((v, f) => { if (!v) throw new Error((f || 'id') + ' 不能为空'); return String(v); }),

    /** 插件配置（只读副本）。 */
    config: hooks.config || {},

    /** 随机。 */
    rng: hooks.rng || defaultRng(),

    /** 模块自己声明了什么（调试用）。 */
    owned,
  };
}

/**
 * 加载全部启用的外部模块。
 *
 * @param {{paths:object, registry:object, logger?:object}} deps
 * @param {object} hooks 注册回调
 * @param {{builtinIds?:string[], defaultEnabled?:boolean}} [opts]
 * @returns {Promise<{loaded:Array<object>, skipped:Array<object>, errors:Array<object>, root:string}>}
 */
export async function loadModules(deps, hooks, opts = {}) {
  const scanned = scanModules(deps, { builtinIds: opts.builtinIds || [] });
  const loaded = [];
  const skipped = [];
  const errors = scanned.errors.slice();

  for (const meta of scanned.items) {
    if (!isEnabled(deps, meta.id, { defaultEnabled: opts.defaultEnabled === true })) {
      skipped.push({ id: meta.id, reason: '未启用' });
      continue;
    }
    if (LOADED.has(meta.id)) { skipped.push({ id: meta.id, reason: '已加载' }); continue; }
    try {
      const mod = await import(pathToFileURL(meta.entry).href + '?v=' + Date.now());
      const def = mod.default || mod;
      const register = typeof def.register === 'function' ? def.register : null;
      if (!register) throw new Error('模块没有导出 register(ctx)');
      const ctx = makeCtx({ deps, meta, hooks });
      await register(ctx);
      LOADED.set(meta.id, meta);
      loaded.push({ id: meta.id, name: meta.name, version: meta.version, owned: ctx.owned });
      deps.logger?.info?.('[模块] 已加载 ' + meta.id + ' v' + meta.version);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push({ path: meta.path, error: meta.id + '：' + msg });
      deps.logger?.warn?.('[模块] 加载失败 ' + meta.id + '：' + msg);
    }
  }
  return { loaded, skipped, errors, root: scanned.root };
}

/** 已加载模块列表。 */
export function loadedModules() {
  return Array.from(LOADED.values());
}

/** 清空（测试用）。 */
export function resetLoaded() {
  LOADED.clear();
}
