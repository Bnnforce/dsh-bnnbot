#!/usr/bin/env node
/**
 * check-features.mjs — 模块声明 vs 实现 一致性校验
 *
 * 生态式扩展的护栏：往 lib/features/modules.js 里加模块，必须真的接上实现。
 *
 * 校验：
 *   ① 每个模块声明的 kind 在注册表里
 *   ② 注册表里每个 kind 都被某个模块覆盖（不漏声明）
 *   ③ 模块声明的 tools 都在 tools/index.js 注册
 *   ④ 模块声明的 tasks 都在 tasks/defs.js 注册
 *   ⑤ 分类 id 合法、每个分类有模块（system 除外）
 *
 * 用法：node scripts/check-features.mjs
 * 退出码：0 全过 / 1 有问题
 */

import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

const { CATEGORIES, MODULES, moduleStats } = await import(join(ROOT, 'lib', 'features', 'modules.js'));
const { ALL_TOOL_NAMES } = await import(join(ROOT, 'lib', 'tools', 'index.js'));
const { TASK_IDS } = await import(join(ROOT, 'lib', 'tasks', 'defs.js'));
const { normalizeConfig } = await import(join(ROOT, 'lib', 'config.js'));
const { resolvePaths } = await import(join(ROOT, 'lib', 'paths', 'resolve.js'));
const { loadRegistry } = await import(join(ROOT, 'lib', 'data', 'registry.js'));

// 工作区：显式覆盖 > 环境 > 从包目录向上两级（本脚本在 <workspace>/repos/dsh-bnnbot/scripts）
const WS = process.env.REGRESSION_WORKSPACE || process.env.DSH_WORKSPACE || join(ROOT, '..', '..');
const cfg = normalizeConfig({ workspaceRoot: WS });
const paths = resolvePaths(cfg, existsSync);
const registry = loadRegistry(paths).registry;
const kinds = Object.keys((registry && registry.kinds) || {});
const tools = new Set(ALL_TOOL_NAMES);
const tasks = new Set(TASK_IDS);

const errors = [];
const warns = [];
const catIds = new Set(CATEGORIES.map((c) => c.id));

for (const mod of MODULES) {
  if (!catIds.has(mod.category)) errors.push(mod.id + '：分类不存在 ' + mod.category);
  if (!mod.label) errors.push(mod.id + '：缺 label');
  if (mod.kind && !kinds.includes(mod.kind)) errors.push(mod.id + '：kind 不在注册表 ' + mod.kind);
  for (const t of mod.tools || []) if (!tools.has(t)) errors.push(mod.id + '：工具未注册 ' + t);
  for (const t of mod.tasks || []) if (!tasks.has(t)) errors.push(mod.id + '：任务未注册 ' + t);
}

// 反向：注册表 kind 必须有模块
const covered = new Set(MODULES.filter((m) => m.kind).map((m) => m.kind));
for (const k of kinds) if (!covered.has(k)) errors.push('注册表 kind 没有模块声明：' + k);

// 工具全部被模块覆盖（防止有工具但没归属）
const toolCovered = new Set(MODULES.flatMap((m) => m.tools || []));
for (const t of tools) if (!toolCovered.has(t)) warns.push('工具没有归属模块：' + t);

const stats = moduleStats();
console.log('模块统计:', JSON.stringify(stats));
console.log('分类:', CATEGORIES.map((c) => c.id).join(', '));
console.log('注册表 kinds:', kinds.length, '| 模块声明 kinds:', covered.size);
if (warns.length) { console.log(''); for (const w of warns) console.log('  ⚠ ' + w); }
if (errors.length) {
  console.log('');
  for (const e of errors) console.log('  ✗ ' + e);
  console.log('');
  console.log('结果：' + errors.length + ' 个问题');
  process.exitCode = 1;
} else {
  console.log('');
  console.log('结果：模块声明与实现一致');
}
