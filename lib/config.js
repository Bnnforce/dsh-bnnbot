/**
 * config.js — 插件配置 schema（Schemastery）
 *
 * 原则：**所有路径都可覆盖，但默认值由推导得来，不写死设备路径。**
 * 空串 = 用推导值；非空 = 用户显式指定（外置卡、测试隔离）。
 *
 * @module dsh-bnnbot/config
 */

import z from '@deepseek-ai/schemastery';

/**
 * 插件配置。
 *
 * - enabled: 总开关，false 时不注册任何工具
 * - workspaceRoot: 工作区根（含 Bot/），空串=自动推导
 * - userDataRoot: 用户数据根，空串={workspaceRoot}/Bot/用户数据
 * - dataRoot: 上游 qqbot 数据根，空串={workspaceRoot}/Bot/dshqqbot
 * - debug: 打印详细日志
 * - ownerIds: 主人 openid 列表（写权限判定用；空 = 所有 owner 级写入都拒）
 */
export const Config = z.object({
  enabled: z.boolean().default(true),
  workspaceRoot: z.string().default(''),
  userDataRoot: z.string().default(''),
  dataRoot: z.string().default(''),
  debug: z.boolean().default(false),
  ownerIds: z.array(z.string()).default([]),
  readPrefer: z.union([z.const('legacy'), z.const('new')]).default('new'),
});

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  /** 关闭 DSH 运行时上下文注入（runtime/time/skill-catalog）。 */
  suppressContext: true,
  /** 外部模块总开关（默认关：安全，需显式打开）。 */
  modulesEnabled: false,
  /** 外部模块默认是否启用（默认停用，需在面板手动开）。 */
  modulesDefaultEnabled: false,
  /** 启动时自动铺随包发布的官方模块（默认开）。 */
  modulesAutoInstall: true,
  workspaceRoot: '',
  userDataRoot: '',
  dataRoot: '',
  debug: false,
  ownerIds: [],
  readPrefer: 'new',
});

/** 把任意输入规范成完整配置（缺字段补默认值，类型不对回退）。 */
export function normalizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  return {
    enabled: src.enabled === undefined ? DEFAULT_CONFIG.enabled : src.enabled !== false,
    workspaceRoot: str(src.workspaceRoot),
    userDataRoot: str(src.userDataRoot),
    dataRoot: str(src.dataRoot),
    debug: src.debug === true,
    ownerIds: Array.isArray(src.ownerIds) ? src.ownerIds.map((x) => String(x).trim()).filter(Boolean) : [],
    // 迁移期默认读旧路径；cutover 之后改 'new'
    // 2026-12-10 翻转：扩展包已切到注册表写入，读也必须读新路径（否则读到旧快照）
    readPrefer: src.readPrefer === 'legacy' ? 'legacy' : 'new',
    suppressContext: src.suppressContext !== false,
    modulesEnabled: src.modulesEnabled === true,
    modulesDefaultEnabled: src.modulesDefaultEnabled === true,
    modulesAutoInstall: src.modulesAutoInstall !== false,
  };
}
