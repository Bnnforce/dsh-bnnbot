/**
 * resolve.js — 路径解析（纯函数，零 IO）
 *
 * 优先级：显式配置 > 环境变量 > 推导默认值。
 * 推导规则见 table.js 的目录图。
 *
 * **本文件不做 mkdir / stat / existsSync**，保证可在任意环境安全调用。
 *
 * @module dsh-bnnbot/paths/resolve
 */

import { join } from 'node:path';
import { homedir } from 'node:os';

/** 本机常见工作区根（按顺序探测由调用方决定，这里只作候选）。 */
const WORKSPACE_CANDIDATES = Object.freeze([
  '/storage/emulated/0/DSH',
  join(homedir(), 'DSH'),
  join(homedir(), 'dsh'),
]);

function env(name) {
  const v = String(process.env[name] ?? '').trim();
  return v || '';
}

/**
 * 推导工作区根：显式配置 > BNN_WORKSPACE_ROOT > 候选探测 > homedir/DSH。
 *
 * @param {object} cfg 规范化后的配置
 * @param {(p:string)=>boolean} [exists] 探测函数（测试可注入，生产传 fs.existsSync）
 * @returns {string}
 */
export function resolveWorkspaceRoot(cfg, exists) {
  if (cfg && cfg.workspaceRoot) return cfg.workspaceRoot;
  const fromEnv = env('BNN_WORKSPACE_ROOT');
  if (fromEnv) return fromEnv;
  if (typeof exists === 'function') {
    for (const cand of WORKSPACE_CANDIDATES) {
      try { if (exists(cand)) return cand; } catch { /* 忽略探测失败 */ }
    }
  } else {
    // 无探测函数时用第一候选（本机约定），调用方可用 existsSync 传入
    return WORKSPACE_CANDIDATES[0];
  }
  return join(homedir(), 'DSH');
}

/**
 * 解析全部路径。
 *
 * @param {object} cfg 规范化后的配置（normalizeConfig 的输出）
 * @param {(p:string)=>boolean} [exists] 目录探测函数
 * @returns {Readonly<Record<string,string>>}
 */
export function resolvePaths(cfg, exists) {
  const workspace = resolveWorkspaceRoot(cfg, exists);
  const bot = join(workspace, 'Bot');
  const dataRoot = (cfg && cfg.dataRoot)
    || env('QQBOT_DATA_ROOT')
    || join(bot, 'dshqqbot');
  const dshHome = env('DSH_HOME') || join(homedir(), '.dsh');
  // ★ 2026-12-10 修：注册表 legacy 里有 `personaData:...`，路径表缺这个 key 会导致
  //   resolveLegacy 返回 null、静默回退到新路径（「旧路径优先」形同虚设）。
  const personaData = env('BNN_PERSONA_DATA') || join(dshHome, 'data', 'dsh-anti-ai-persona');
  const userData = (cfg && cfg.userDataRoot) || join(bot, '用户数据');

  return Object.freeze({
    workspace,
    bot,
    dshHome,
    dataRoot,
    userData,
    content: join(userData, 'content'),
    config: join(userData, 'config'),
    state: join(userData, 'state'),
    logs: join(userData, 'logs'),
    cache: join(userData, 'cache'),
    archive: join(userData, 'archive'),
    registry: join(userData, '_registry.json'),
    persona: join(bot, '人格'),
    imageRoot: join(bot, '美图库'),
    eventRoot: join(bot, '事件库'),
    scenarioRoot: join(bot, '场景'),
    reportRoot: join(bot, '周报'),
    taskCenter: join(bot, '任务中心'),
    /** 外部模块目录（跟数据在一起）。 */
    modulesRoot: join(bot, 'modules'),
    extData: join(dataRoot, '.qqbot-extensions', 'data'),
    qqbotData: join(dataRoot, '.qqbot'),
    personaData,
    snapshot: join(dshHome, 'data', 'dsh-bnnbot', 'state', 'paths.snapshot.json'),
  });
}
