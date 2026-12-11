/**
 * dsh-bnnbot — 主入口
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 这个插件只干三件事：
 *
 *   ① **路径**：全项目唯一的路径真相源（paths/），算完写快照给 UI 包。
 *   ② **数据**：按 Bot/用户数据/_registry.json 取路径，统一读写（data/）。
 *   ③ **工具**：把数据变成模型能调的工具（tools/）。
 *
 * 不干的事：不碰人格文案、不碰 QQ 协议、不实现玩法规则。
 *
 * 官方规范四件套：name / inject / Config / apply —— 缺一不可。
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * @module dsh-bnnbot
 */

import { existsSync } from 'node:fs';
import { Config, normalizeConfig } from './config.js';
import { resolvePaths } from './paths/resolve.js';
import { writeSnapshot } from './paths/snapshot.js';
import { loadRegistry, listEntries } from './data/registry.js';
import { createLogger } from './shared/log.js';
import { TOOL_MAKERS } from './tools/index.js';
import { defineTool as _defineTool } from '@deepseek-ai/dsh-tools';
import { createBus } from './events/bus.js';
import { join } from 'node:path';
import { readJson } from './data/io/read.js';
import { createScheduler } from './tasks/scheduler.js';
import { registerHandlers } from './events/index.js';

export const name = 'bnnbot';

/** 依赖 cordis 的工具注册服务；没有它本插件无所作为。 */
export const inject = ['tools', 'llm'];

export { Config };

/** 事件桥的全局符号（扩展包用同一个 Symbol.for 取）。 */
export const BRIDGE_SYMBOL = Symbol.for('bnnbot.events.v1');

/**
 * 建总线并挂 handler（也导出来，便于测试与其它插件复用）。
 *
 * @param {{paths:object, registry:object, config?:object, logger?:object}} deps
 * @returns {{bus:object, dispose:()=>void}}
 */
export function createEventBus(deps) {
  const bus = createBus({ logger: deps.logger });
  const disposeHandlers = registerHandlers(bus, deps);
  return {
    bus,
    dispose() {
      try { disposeHandlers(); } catch { /* 忽略 */ }
    },
  };
}

/**
 * 插件入口。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} rawConfig 由 Config schema 解析后的配置
 * @returns {Promise<void>}
 */
export async function apply(ctx, rawConfig) {
  const cfg = normalizeConfig(rawConfig);
  const logger = createLogger({ debug: cfg.debug });

  if (!cfg.enabled) {
    logger.info('已禁用（config.enabled=false），不注册工具');
    return;
  }

  const paths = resolvePaths(cfg, existsSync);

  // 路径快照：幂等写，内容没变不落盘
  const snap = writeSnapshot(paths.snapshot, paths);
  logger.debug('路径快照 ' + (snap.written ? '已更新' : '未变') + '：' + snap.file);

  // 注册表：坏了不阻止注册工具，但每次调用会明确报「注册表里没有这个 kind」
  const loaded = loadRegistry(paths);
  let registry = loaded.registry;
  if (!loaded.ok) {
    logger.warn(loaded.error + '（工具会返回明确错误，不会静默写错地方）');
    registry = { version: 1, kinds: {}, configs: {}, states: {}, logs: {}, caches: {}, archive: {} };
  }

  const deps = { paths, registry, logger, config: cfg, ctx };

  /** 外部模块注册的能力（模块加载后写入；caps 用原型链叠加，动态可见）。 */
  const extCaps = Object.create(null);

  // 任务中心：插件内自驱动调度（不依赖 qqbot）
  // ── 关闭 DSH 的运行时上下文注入 ─────────────────────────────────────────
  //
  // QQ 群里每轮都收到 runtime-context / time-context / skill-catalog / 环境说明，
  // 纯浪费 token 且暴露 DSH 内部结构。DSH 提供公开开关：
  //   systemPrompt.suppressRuntimeContext()  ⇒ 本 plugin 作用域内不再生成
  //
  // 前提：内核把三处注入的 required 改成 false（Bot/维护/05-工具/patch-suppress-context.mjs），
  // 否则 suppress 调了也不生效（历史踩坑）。
  //
  // 之前这段在 bnnbotbox 里，它停用后注入就回来了 —— 现在归位到唯一实现。
  if (cfg.suppressContext !== false) {
    try {
      const sp = (typeof ctx.get === 'function' ? ctx.get('systemPrompt') : null) || ctx.systemPrompt;
      if (sp && typeof sp.suppressRuntimeContext === 'function') {
        sp.suppressRuntimeContext();
        logger.info('已关闭运行时上下文注入（runtime/time/skill-catalog）');
      } else {
        logger.warn('systemPrompt.suppressRuntimeContext 不可用：上下文注入可能仍存在');
      }
    } catch (e) {
      logger.warn('关闭上下文注入失败：' + (e instanceof Error ? e.message : String(e)));
    }
  }

  const scheduler = createScheduler(deps, {}) ;
  deps.scheduler = scheduler;

  // 事件总线：扩展包投递，插件分发（同一进程，用 globalThis 传对象）
  const { bus, dispose } = createEventBus(deps);
  try {
    if (typeof ctx?.effect === 'function') {
      ctx.effect(() => () => { try { dispose(); } catch { /* 忽略 */ } });
    }
    globalThis[BRIDGE_SYMBOL] = {
      version: 1,
      emit: (type, payload) => bus.emit(type, payload),
      types: () => bus.types(),
      stats: () => bus.stats(),
      /** 模块注册监听用（内部）。 */
      on: (type, fn) => bus.on(type, fn),
    };
    logger.debug('事件桥已挂：' + bus.types().join(', '));
  } catch (e) {
    logger.warn('事件桥挂载失败：' + (e instanceof Error ? e.message : String(e)));
  }
  try {
    scheduler.start();
    if (typeof ctx?.effect === 'function') {
      ctx.effect(() => () => { try { scheduler.stop(); } catch { /* 忽略 */ } });
    }
    logger.info('任务中心：' + scheduler.list().length + ' 个任务（' + scheduler.list().map((t) => t.id).join(', ') + '）');
  } catch (e) {
    logger.warn('任务调度启动失败：' + (e instanceof Error ? e.message : String(e)));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // 管理桥（面板用）：同进程 globalThis，UI 插件通过它读任务/路径/数据
  //
  // 为什么不走 HTTP：面板插件和业务插件在同一进程，跨包 import 会断；
  // 开端口又要额外鉴权。Symbol 桥是这套架构里已用的做法。
  try {
    const ADMIN = Symbol.for('bnnbot.admin.v1');
    globalThis[ADMIN] = {
      version: 1,
      tasks: {
        list: () => scheduler.list(),
        run: (id) => scheduler.runNow(String(id || '')),
        configure: (id, patch) => scheduler.configure(String(id || ''), patch || {}),
        start: () => scheduler.start(),
        stop: () => scheduler.stop(),
        isStarted: () => scheduler.isStarted() === true,
        history: (id) => {
          const t = scheduler.list().find((x) => x.id === String(id || ''));
          return t ? (t.history || []) : [];
        },
        /** 扩展包任务启停（写 Bot/任务中心/tasks.json，写前备份）。 */
        externalToggle: (id, enabled) => {
          try {
            const f = join(deps.paths.taskCenter, 'tasks.json');
            const j = readJson(f, null);
            const arr = j && Array.isArray(j.tasks) ? j.tasks : null;
            if (!arr) return { ok: false, error: 'tasks.json 结构不认识' };
            const target = arr.find((t) => t && String(t.id) === String(id));
            if (!target) return { ok: false, error: '找不到任务：' + id };
            const backup = join(deps.paths.archive, 'bak', 'tasks', new Date().toISOString().replace(/[:.]/g, '-') + '.json');
            requireWrite().writeJsonAtomic(backup, j);
            target.enabled = enabled !== false;
            const w = requireWrite().writeJsonAtomic(f, j);
            if (!w.ok) return { ok: false, error: '写入失败：' + (w.error || '未知') };
            requireAudit().appendAudit(deps, {
              action: 'tasks.externalToggle',
              by: 'panel',
              args: { id: String(id), enabled: target.enabled },
              ok: true,
              detail: 'backup=' + backup,
            });
            return { ok: true, id: String(id), enabled: target.enabled, backup };
          } catch (e) {
            return { ok: false, error: e instanceof Error ? e.message : String(e) };
          }
        },
        /** 扩展包任务（qqbot 任务中心，只读）。 */
        external: () => {
          try {
            const f = join(deps.paths.taskCenter, 'tasks.json');
            const j = readJson(f, null);
            const arr = j && Array.isArray(j.tasks) ? j.tasks : (Array.isArray(j) ? j : []);
            return arr
              .filter((t) => t && t.id)
              .map((t) => ({
                id: String(t.id),
                owner: String(t.owner || ''),
                run: String(t.run || ''),
                enabled: t.enabled !== false,
                everyMs: Number(t.everyMs) || 0,
                note: String(t.note || '').slice(0, 200),
              }));
          } catch {
            return [];
          }
        },
      },
      status: {
        overview: () => requireStatus().overview(deps),
        diagnose: () => requireStatus().diagnose(deps),
      },
      audit: {
        read: (limit) => requireAudit().readAudit(deps, limit),
        write: (rec) => requireAudit().appendAudit(deps, rec || {}),
      },
      content: {
        list: (kind) => requireContent().listContent(deps, String(kind || '')),
        read: (kind, key) => requireContent().readContent(deps, String(kind || ''), String(key || '')),
        write: (input) => requireContent().writeContent(deps, input || {}),
        remove: (input) => requireContent().removeContent(deps, input || {}),
        restore: (input) => requireContent().restoreContent(deps, input || {}),
      },
      logs: {
        list: () => requireLogs().listLogs(deps),
        read: (name, lines) => requireLogs().readLog(deps, String(name || ''), lines),
      },
      test: {
        run: (opts) => requireSelftest().selfTest(deps, opts || {}),
        regression: () => requireRegression().runRegression(deps),
      },
      // 能力层：扩展包命令/卡片直接调这些，避免算法第二份
      caps: {
        points: {
          read: (openid) => requireDataPoints().readPoints(deps, String(openid || '')),
          store: () => requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)),
          balance: (openid) => {
            try { return Number(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)).read(String(openid || ''))?.balance) || 0; } catch { return 0; }
          },
          checkin: (openid, name, nowMs) => requireEarn().doCheckin(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), name, nowMs }),
          status: (openid, nowMs) => requireEarn().todayStatus(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), String(openid || ''), nowMs),
          pay: async (openid, price, reason, nowMs) => requireSpend().pay(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), price, reason, nowMs }),
          refund: async (openid, amount, reason, nowMs) => requireSpend().refund(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), amount, reason, nowMs }),
          fortune: (p) => requireEarn().fromFortune(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          rps: (p) => requireEarn().fromRps(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          play: (p) => requireEarn().fromPlay(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          pairing: (p) => requireEarn().fromPairing(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
        },
        play: {
          fortune: (p) => requireGames().drawFortune({
            cfg: requireGames().resolveConfig(requirePointsIndex().loadGameConfig(deps)),
            lines: requireGames().loadFortuneLines(deps),
            ...p,
          }),
          blind: (rng) => requireGames().pickBlindHand(rng),
          judge: (mine, theirs) => requireGames().judgeRps(String(mine), String(theirs)),
          dice: (expr, rng, cfg) => requireGames().rollDiceData(expr, cfg || requireGames().resolveConfig(requirePointsIndex().loadGameConfig(deps)), rng),
          lotteryPrize: (rng) => requireLottery().drawPrize(rng),
        },
        status: () => requireMisc().statusOf(deps),
        selfCheck: () => requireMisc().selfCheck(deps),
        onThisDay: (groupId, limit) => requireMisc().onThisDay(deps, { groupId: String(groupId || ''), limit }),
        pairing: { draw: (input) => requirePairing().drawPairing(deps, input) },
        lottery: { draw: (input) => requireLottery().draw(deps, input) },
        slang: {
          read: (groupId) => requireSlang().readSlang(deps, String(groupId || '')),
          mine: (groupId, opts) => requireSlang().mineCandidates(deps, String(groupId || ''), opts),
          approve: (groupId, word, definition) => requireSlang().approveSlang(deps, String(groupId || ''), String(word || ''), definition),
          remove: (groupId, word) => requireSlang().removeSlangWord(deps, String(groupId || ''), String(word || '')),
          writeCandidates: (groupId, words, meta) => requireSlang().writeCandidatesMd(deps, String(groupId || ''), words || [], meta || {}),
          dropCandidate: (groupId, word) => requireSlang().dropCandidate(deps, String(groupId || ''), String(word || '')),
        },
        memoir: { build: (input) => requireMemoir().buildMemoir(deps, input) },
        people: { summarize: (input) => requirePeople().summarizeFromHistory(deps, input) },
      },
      modulesAdmin: () => {
        try {
          const scan = requireScan();
          const state = requireModState();
          const builtin = requireModules().MODULES || [];
          const r = scan.scanModules(deps, { builtinIds: builtin.map((m) => m.id) });
          const st = state.readState(deps);
          const items = builtin.map((m) => ({
            id: m.id, name: m.label || m.id, source: 'builtin', version: '内置',
            description: m.desc || '', enabled: !st.disabled.includes(m.id),
            kind: m.kind || null, tools: (m.tools || []).length, tasks: (m.tasks || []).length,
          })).concat(r.items.map((m) => ({
            id: m.id, name: m.name, source: 'external', version: m.version,
            description: m.description || '', enabled: st.enabled.includes(m.id),
            form: m.form, author: m.author || '',
          })));
          return { root: r.root, items, errors: r.errors, modulesEnabled: cfg.modulesEnabled === true };
        } catch (e) {
          return { root: '', items: [], errors: [{ error: e instanceof Error ? e.message : String(e) }], modulesEnabled: false };
        }
      },
      modulesToggle: (id, enabled) => {
        try {
          const r = requireModState().setEnabled(deps, String(id), enabled === true);
          if (r.ok) requireAudit().appendAudit(deps, { action: 'modules.toggle', by: 'panel', args: { id: String(id), enabled: enabled === true }, ok: true, detail: '' });
          return r.ok ? { ok: true, id: String(id), enabled: enabled === true, restartRequired: true } : r;
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      modulesInstallOfficial: () => {
        try {
          requireInstall();
          return requireInstall().installOfficial(deps, {});
        } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      },
      modulesInstallZip: (base64) => {
        try {
          const buf = Buffer.from(String(base64 || ''), 'base64');
          if (!buf.length) return { ok: false, error: '空文件' };
          const r = requireInstall().installZip(deps, buf, { enable: false });
          if (r.ok) requireAudit().appendAudit(deps, { action: 'modules.installZip', by: 'panel', args: { id: r.id }, ok: true, detail: 'files=' + r.files });
          return r;
        } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      },
      modulesUninstall: (id) => {
        try {
          const r = requireInstall().uninstallModule(deps, String(id || ''));
          if (r.ok) requireAudit().appendAudit(deps, { action: 'modules.uninstall', by: 'panel', args: { id: String(id) }, ok: true, detail: r.trash || '' });
          return r;
        } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      },
      modulesRescan: () => {
        try {
          return requireScan() ? { ok: true, note: '重启插件后生效' } : { ok: false, error: '扫描器不可用' };
        } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      },
      modules: () => {
        const m = requireModules();
        const g = typeof m.groupByCategory === 'function' ? m.groupByCategory(deps.registry) : { categories: [], missing: [] };
        return { ...g, stats: typeof m.moduleStats === 'function' ? m.moduleStats() : {}, generatedAt: Date.now() };
      },
      paths: {
        info: () => ({
          root: paths.userData,
          workspace: paths.workspace,
          bot: paths.bot,
          readPrefer: cfg.readPrefer,
          registry: paths.registry,
          snapshot: paths.snapshot,
          // 完整路径表：面板的 /paths/* 端点优先用它（避免面板自己推导出错误的工作区）
          paths: { ...paths },
        }),
        /** 内存里的注册表（权威，避免面板去磁盘猜路径）。 */
        registry: () => deps.registry,
        list: () => requirePaths().listPaths(deps),
        set: (input) => requirePaths().setPath(deps, input || {}),
        check: () => requirePaths().checkPaths(deps),
        validate: (p) => requirePaths().validateRelPath(p),
      },
    };
    // 外部模块能力稍后由 loadModules 注册，这里共享同一个 caps 对象
    globalThis[ADMIN].capsExt = extCaps;
    Object.setPrototypeOf(globalThis[ADMIN].caps, extCaps);
    logger.debug('管理桥已挂');
  } catch (e) {
    logger.warn('管理桥挂载失败：' + (e instanceof Error ? e.message : String(e)));
  }

  /** 惰性模块（避免 apply 时把所有 domain 都拉起来）。 */
  const _mods = {};
  async function mod(path) {
    if (!_mods[path]) _mods[path] = await import(path);
    return _mods[path];
  }
  const requireMisc = () => _mods['./domain/misc/index.js'] || {};
  const requirePairing = () => _mods['./domain/pairing/index.js'] || {};
  const requireLottery = () => _mods['./domain/lottery/index.js'] || {};
  const requireSlang = () => _mods['./domain/slang/index.js'] || {};
  const requireMemoir = () => _mods['./domain/memoir/index.js'] || {};
  const requirePeople = () => _mods['./domain/people/index.js'] || {};
  const requirePointsIndex = () => _mods['./play/points/index.js'] || {};
  const requireDataPoints = () => _mods['./data/kinds/points.js'] || {};
  const requireEarn = () => _mods['./play/points/earn.mjs'] || {};
  const requireSpend = () => _mods['./play/points/spend.mjs'] || {};
  const requireGames = () => _mods['./play/games.mjs'] || {};
  const requirePaths = () => _mods['./admin/paths.js'] || {};
  const requireStatus = () => _mods['./admin/status.js'] || {};
  const requireAudit = () => _mods['./admin/audit.js'] || {};
  const requireContent = () => _mods['./admin/content.js'] || {};
  const requireLogs = () => _mods['./admin/logs.js'] || {};
  const requireSelftest = () => _mods['./admin/selftest.js'] || {};
  const requireRegression = () => _mods['./admin/regression.js'] || {};
  const requireModules = () => _mods['./features/modules.js'] || {};
  const requireToolsDefine = () => ({ defineTool: _defineTool });
  const requirePolicy = () => _mods['./data/policy.js'] || {};
  const requireValid = () => _mods['./shared/valid.js'] || {};
  const requireMembers = () => _mods['./data/kinds/members.js'] || {};
  const requireScan = () => _mods['./modules/scan.js'] || {};
  const requireModState = () => _mods['./modules/state.js'] || {};
  const requireInstall = () => _mods['./modules/install.js'] || {};
  const requireWrite = () => _mods['./data/io/write.js'] || {};
  // 预加载（同步可用）
  await Promise.all([
    mod('./domain/misc/index.js'),
    mod('./domain/pairing/index.js'),
    mod('./domain/lottery/index.js'),
    mod('./domain/slang/index.js'),
    mod('./domain/memoir/index.js'),
    mod('./domain/people/index.js'),
    mod('./play/points/index.js'),
    mod('./play/points/earn.mjs'),
    mod('./play/points/spend.mjs'),
    mod('./play/games.mjs'),
    mod('./admin/paths.js'),
    mod('./admin/status.js'),
    mod('./admin/audit.js'),
    mod('./admin/content.js'),
    mod('./admin/logs.js'),
    mod('./admin/selftest.js'),
    mod('./admin/regression.js'),
    mod('./features/modules.js'),
    mod('./data/policy.js'),
    mod('./shared/valid.js'),
    mod('./data/kinds/members.js'),
    mod('./modules/scan.js'),
    mod('./modules/state.js'),
    mod('./modules/install.js'),
    mod('./data/io/write.js'),
    mod('./data/kinds/points.js'),
  ]);

  let registered = 0;
  /** 已注册工具名（模块去重用）。 */
  const toolNames = new Set();
  for (const item of TOOL_MAKERS) {
    try {
      const t = item.make(deps);
      ctx.tools.register(t);
      if (t && t.name) toolNames.add(t.name);
      registered += 1;
    } catch (e) {
      logger.error('注册工具失败：' + (e instanceof Error ? e.message : String(e)));
    }
  }

  // ── 外部模块加载（毛坯房的插座）────────────────────────────────────────
  // 默认关闭（config.modulesEnabled）；单个模块失败只 warn，不影响主流程。
  if (cfg.modulesEnabled === true) {
    try {
      const { loadModules } = await import('./modules/loader.js');
      const { MODULES } = await import('./features/modules.js');
      const r = await loadModules(deps, {
        hasTool: (n) => toolNames.has(n),
        registerTool: (make) => {
          const t = make(deps);
          ctx.tools.register(t);
          if (t && t.name) toolNames.add(t.name);
          registered += 1;
        },
        registerTask: (def) => { try { deps.scheduler.add(def); } catch (e) { logger.warn('模块任务注册失败：' + (e instanceof Error ? e.message : String(e))); } },
        registerEvent: (type, fn) => { try { globalThis[BRIDGE_SYMBOL]?.on?.(type, fn); } catch (e) { logger.warn('模块事件注册失败：' + (e instanceof Error ? e.message : String(e))); } },
        registerCap: (name, fn) => { extCaps[name] = fn; },
        points: {
          read: (openid) => requireDataPoints().readPoints(deps, String(openid || '')),
          store: () => requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)),
          balance: (openid) => {
            try { return Number(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)).read(String(openid || ''))?.balance) || 0; } catch { return 0; }
          },
          pay: (openid, price, reason, nowMs) => requireSpend().pay(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), price, reason, nowMs }),
          refund: (openid, amount, reason, nowMs) => requireSpend().refund(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), amount, reason, nowMs }),
          status: (openid, nowMs) => requireEarn().todayStatus(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), String(openid || ''), nowMs),
          checkin: (openid, name, nowMs) => requireEarn().doCheckin(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), { openid: String(openid || ''), name, nowMs }),
          fromFortune: (p) => requireEarn().fromFortune(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          fromRps: (p) => requireEarn().fromRps(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          fromPlay: (p) => requireEarn().fromPlay(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          store: () => requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)),
          canPlaySelf: (userId, requestedBy) => requirePointsIndex().canPlaySelf(deps, String(userId || ''), String(requestedBy || '')),
          checkinRun: (p) => requirePointsIndex().checkin(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          fromFortune: (p) => requireEarn().fromFortune(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          fromRps: (p) => requireEarn().fromRps(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
          fromPlay: (p) => requireEarn().fromPlay(requirePointsIndex().createStore(deps, requirePointsIndex().loadGameConfig(deps)), p),
        },
        defineTool: (def) => _defineTool(def),
        /** 玩法原语：与主插件内部完全一致的函数，模块直接用，行为不变。 */
        games: {
          rollDiceData: (expr) => requireGames().rollDiceData(expr, undefined),
          normalizeRps: (h) => requireGames().normalizeRps(h),
          pickBlindHand: () => requireGames().pickBlindHand(),
          judgeRps: (m, t) => requireGames().judgeRps(String(m), String(t)),
          drawFortune: (p) => requireGames().drawFortune(p),
          fortuneDateKey: (now) => requireGames().fortuneDateKey ? requireGames().fortuneDateKey(now) : '',
        },
        lottery: {
          draw: (input) => requireLottery().draw(deps, input),
          drawPrize: (rng) => requireLottery().drawPrize(rng),
        },
        pairing: {
          draw: (input) => requirePairing().drawPairing(deps, input),
        },
        members: {
          listCandidates: (groupId) => requireMembers().listMemberCandidates(deps, String(groupId || '')),
        },
        policy: {
          denyMessage: (v) => requirePolicy().denyMessage(v),
        },
        assertId: (v, field) => requireValid().assertId(v, field),
        config: { ...cfg, ownerIds: (cfg.ownerIds || []).slice() },
        config: { ...cfg },
      }, { builtinIds: (MODULES || []).map((m) => m.id), defaultEnabled: cfg.modulesDefaultEnabled === true });
      if (r.loaded.length) logger.info('外部模块：' + r.loaded.map((m) => m.id).join(', ') + '（工具 ' + registered + ' 个）');
      for (const e of r.errors) logger.warn('[模块] ' + e.error);
    } catch (e) {
      logger.warn('模块系统不可用：' + (e instanceof Error ? e.message : String(e)));
    }
  }

  const total = loaded.ok ? listEntries(registry).length : 0;
  logger.info('就绪：' + registered + ' 个工具，注册表 ' + total + ' 条，数据根 ' + paths.userData);
}

export default { name, inject, Config, apply };
