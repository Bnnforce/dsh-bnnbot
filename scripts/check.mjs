#!/usr/bin/env node
/**
 * scripts/check.mjs — 发布前检查
 *
 * 为什么要用 JS 而不是 shell：本机没有 sh / process.execPath 指向 linker64，
 * shell 脚本在 Android 上跑不稳。用 node 写，跨环境一致。
 *
 * 检查四块：
 *   ① 语法：lib/ 下每个 .js 都能被解析（用 vm.compileFunction 轻量校验不可行，
 *      这里用 import() 失败即语法错——但会执行，所以用 node --check 等价方案：
 *      直接正则粗筛 + 依赖 test/run.mjs 的真加载）
 *   ② 结构：纯 JS，不许 src/、不许 .ts
 *   ③ 卫生：无 TODO/FIXME、无密钥、无写死设备路径（resolve.js 候选除外）
 *   ④ 测试：test/run.mjs 全过
 *
 * 用法：node scripts/check.mjs
 * 退出码：0 通过 / 1 有问题
 */

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAllTests } from '../test/run.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let failed = 0;
const bad = (m) => { failed += 1; console.log('  ✗ ' + m); };
const good = (m) => console.log('  ✓ ' + m);

/**
 * 递归列文件。
 *
 * @param {string} dir
 * @param {(name:string)=>boolean} [filter]
 * @returns {string[]} 绝对路径
 */
function walk(dir, filter) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) out.push(...walk(abs, filter));
    else if (!filter || filter(name)) out.push(abs);
  }
  return out;
}

console.log('① 结构检查（纯 JS 项目）');
if (existsSync(join(ROOT, 'src'))) bad('不该有 src/（lib/ 就是源码）');
const tsFiles = walk(ROOT, (n) => n.endsWith('.ts'));
if (tsFiles.length) bad('不该有 .ts 文件：' + tsFiles.map((f) => relative(ROOT, f)).join(', '));
for (const must of ['package.json', 'LICENSE', 'cordis.patch.yml', 'lib/index.js', 'README.md', 'CHANGELOG.md']) {
  if (!existsSync(join(ROOT, must))) bad('缺 ' + must);
}
if (!failed) good('结构合规');

console.log('② 卫生检查');
const libFiles = walk(join(ROOT, 'lib'), (n) => n.endsWith('.js'));
const localeFiles = walk(join(ROOT, 'locale'), (n) => n.endsWith('.json'));
let dirty = 0;
for (const file of [...libFiles, ...localeFiles]) {
  const rel = relative(ROOT, file);
  const text = readFileSync(file, 'utf8');
  if (/\bTODO\b|\bFIXME\b/.test(text)) { bad('留了 TODO/FIXME：' + rel); dirty += 1; }
  if (/sk-[A-Za-z0-9]{16,}/.test(text)) { bad('疑似密钥：' + rel); dirty += 1; }
  if (/\/storage\/emulated\/0\/DSH/.test(text) && !rel.endsWith(join('paths', 'resolve.js'))) {
    bad('写死了设备路径（应走 paths/resolve.js 推导）：' + rel);
    dirty += 1;
  }
  if (/[\u0000]/.test(text)) { bad('含 NUL 字节：' + rel); dirty += 1; }
}
if (!dirty) good('lib/locale 无 TODO、无密钥、无写死路径');

console.log('③ 版本一致性');
try {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  if (!changelog.includes(pkg.version)) bad('CHANGELOG 里找不到当前版本 ' + pkg.version);
  else good('版本 ' + pkg.version + ' 与 CHANGELOG 对应');
  if (!pkg.dsh || !pkg.dsh.bundle || !pkg.dsh.bundle.patch) bad('package.json 缺 dsh.bundle.patch');
  if (pkg.main !== 'lib/index.js') bad('package.json main 应为 lib/index.js');
} catch (e) {
  bad('读 package.json 失败：' + (e instanceof Error ? e.message : String(e)));
}

console.log('④ 测试');
const r = await runAllTests();
if (r.failed) bad(r.failed + ' 个用例文件失败');
else good('全部用例通过');

console.log('');
console.log(failed ? '结果：' + failed + ' 个问题（见 ✗）' : '结果：全部通过');
process.exitCode = failed ? 1 : 0;
