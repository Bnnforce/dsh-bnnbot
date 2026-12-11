#!/usr/bin/env node
/**
 * regression.mjs — 全量回归（一条命令）
 *
 * 三段：
 *   ① 单元测试（24 个文件，同进程 import）
 *   ② 运行期回归自检（临时工作区，12 项）
 *   ③ 真实数据只读冒烟（不写任何东西）
 *
 * 用法：
 *   node scripts/regression.mjs            # 全部
 *   node scripts/regression.mjs --fast     # 跳过单元测试
 *
 * 退出码：0 全过 / 1 有失败
 */

import { mkdtempSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
// 注意：DSH 工具执行时会把 DSH_WORKSPACE 指到 tmp 沙箱，所以这里不接受它，只认显式参数。
// 工作区：显式覆盖 > 环境 > 从包目录向上两级（<workspace>/repos/dsh-bnnbot/scripts）
const REAL_WORKSPACE = process.env.REGRESSION_WORKSPACE || process.env.DSH_WORKSPACE || join(ROOT, '..', '..');
const REAL_USERDATA = join(REAL_WORKSPACE, 'Bot', '用户数据');
const fast = process.argv.includes('--fast');

let failed = 0;
const line = (s) => console.log(s);

async function unitTests() {
  line('① 单元测试');
  try {
    const { runAllTests } = await import(join(ROOT, 'test', 'run.mjs'));
    const r = await runAllTests();
    if (r.failed > 0) { failed += 1; line('  ✗ ' + r.failed + ' 个用例文件失败'); }
    else line('  ✓ ' + r.files + ' 个文件通过（' + r.ms + 'ms）');
  } catch (e) {
    failed += 1;
    line('  ✗ 单元测试跑不起来：' + (e instanceof Error ? e.message : String(e)));
  }
}

async function runtimeSelftest() {
  line('② 运行期回归自检（临时工作区）');
  const ws = mkdtempSync(join(tmpdir(), 'regr-'));
  const ud = join(ws, 'Bot', '用户数据');
  try {
    mkdirSync(join(ud, 'logs'), { recursive: true });
    const reg = join(REAL_USERDATA, '_registry.json');
    if (existsSync(reg)) copyFileSync(reg, join(ud, '_registry.json'));
    const { apply } = await import(join(ROOT, 'lib', 'index.js'));
    await apply({ tools: { register() {} }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
      { enabled: true, workspaceRoot: ws, userDataRoot: ud, dataRoot: '' });
    const b = globalThis[Symbol.for('bnnbot.admin.v1')];
    if (!b) { failed += 1; line('  ✗ 管理桥没挂上'); return; }
    const r = b.test.run({ offline: true });
    for (const it of r.items) {
      if (!it.ok && !it.skipped) {
        failed += 1;
        line('  ✗ ' + it.label + '：' + it.detail);
      }
    }
    line('  ' + (r.ok ? '✓' : '✗') + ' 自检 ' + r.passed + '/' + r.total + ' 通过' + (r.skipped ? '（' + r.skipped + ' 项临时环境跳过）' : ''));
  } catch (e) {
    failed += 1;
    line('  ✗ 自检跑不起来：' + (e instanceof Error ? e.message : String(e)));
  }
}

async function realSmoke() {
  line('③ 真实数据只读冒烟');
  try {
    const { normalizeConfig } = await import(join(ROOT, 'lib', 'config.js'));
    const { resolvePaths } = await import(join(ROOT, 'lib', 'paths', 'resolve.js'));
    const { loadRegistry } = await import(join(ROOT, 'lib', 'data', 'registry.js'));
    const { checkPaths } = await import(join(ROOT, 'lib', 'admin', 'paths.js'));
    const cfg = normalizeConfig({ workspaceRoot: REAL_WORKSPACE });
    const paths = resolvePaths(cfg, existsSync);
    const deps = { paths, registry: loadRegistry(paths).registry, config: cfg };
    const chk = checkPaths(deps);
    if (chk.ok) line('  ✓ 注册表 ' + chk.entries + ' 条全部落盘');
    else { failed += 1; line('  ✗ 路径缺失 ' + chk.missing.length + ' / 非法 ' + chk.invalid.length); }
    const reg = deps.registry;
    const kinds = Object.keys((reg && reg.kinds) || {});
    if (kinds.length >= 15) line('  ✓ 数据类别 ' + kinds.length + ' 类');
    else { failed += 1; line('  ✗ 数据类别只有 ' + kinds.length + ' 类'); }
    if (existsSync(join(paths.userData, 'content', 'points'))) line('  ✓ 积分账本存在');
    else line('  · 积分账本为空（新装环境正常）');
  } catch (e) {
    failed += 1;
    line('  ✗ 冒烟失败：' + (e instanceof Error ? e.message : String(e)));
  }
}

line('全量回归（' + (fast ? 'fast' : 'full') + '）');
if (!fast) await unitTests();
await runtimeSelftest();
await realSmoke();
line('');
line(failed === 0 ? '结果：全部通过' : '结果：' + failed + ' 处失败');
process.exitCode = failed === 0 ? 0 : 1;
