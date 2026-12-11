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
  /**
   * 模块系统总开关（默认 **开**）。
   *
   * 2026-12-11 定：玩法已拆成随包发布的官方模块（play-*）。
   * 若这里默认 false，主插件不再注册 play_*，模块又不加载
   * ⇒ 玩法工具**直接消失**（实测踩过：以为「指令玩法飞升」）。
   *
   * 安全边界不靠这个开关，靠：
   *   · modulesDefaultEnabled=false（第三方模块默认停用，需面板手动开）
   *   · 只有 modules/official/* 随包铺设并默认启用
   */
  modulesEnabled: true,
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
    modulesEnabled: src.modulesEnabled !== false,
    modulesDefaultEnabled: src.modulesDefaultEnabled === true,
    modulesAutoInstall: src.modulesAutoInstall !== false,
  };
}
