/**
 * architecture.test.mjs — 分层与边界的静态检查
 *
 * 这些不是「功能对不对」，而是「结构有没有被后来的人拆掉」：
 * 分层一旦被绕过，形状知识就会重新散开，那正是这一轮要消灭的东西。
 */

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSuite } from '../harness.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const s = createSuite('architecture');

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const listDir = (rel) => readdirSync(join(ROOT, rel)).filter((f) => f.endsWith('.js'));

await s.t('工具层不许直接碰 io（形状知识只在 data 层）', () => {
  const bad = [];
  for (const f of listDir('lib/tools')) {
    const src = read('lib/tools/' + f);
    if (src.includes("from '../data/io/")) bad.push(f);
  }
  s.eq(bad, [], '违规文件');
});

await s.t('工具层不许直接读文件系统', () => {
  const bad = [];
  for (const f of listDir('lib/tools')) {
    const src = read('lib/tools/' + f);
    if (/from 'node:fs'/.test(src)) bad.push(f);
  }
  s.eq(bad, [], '违规文件');
});

await s.t('每个 kind 模块都走 registry 取路径（不拼字符串）', () => {
  const files = listDir('lib/data/kinds');
  s.ok(files.length >= 8, 'kind 模块数量：' + files.length);
  const bad = [];
  for (const f of files) {
    const src = read('lib/data/kinds/' + f);
    if (!src.includes("from '../registry.js'")) bad.push(f);
  }
  s.eq(bad, [], '没走 registry 的 kind');
});

await s.t('data 层不许反向依赖 tools', () => {
  const bad = [];
  for (const f of [...listDir('lib/data'), ...listDir('lib/data/io'), ...listDir('lib/data/kinds')]) {
    const rel = f.endsWith('.js') && existsSync(join(ROOT, 'lib/data', f)) ? 'lib/data/' + f : null;
    if (!rel) continue;
    if (read(rel).includes("tools/")) bad.push(rel);
  }
  s.eq(bad, [], '反向依赖');
});

await s.t('paths 层零 IO（不 import node:fs）', () => {
  for (const f of listDir('lib/paths')) {
    const src = read('lib/paths/' + f);
    if (f === 'snapshot.js') {
      s.ok(src.includes('node:fs'), 'snapshot 必须能写盘');
      continue;
    }
    s.eq(src.includes("from 'node:fs'"), false, f + ' 不该有 IO');
  }
});

await s.t('人格算法层必须纯净（零 IO、零卡片）', () => {
  const files = readdirSync(join(ROOT, 'lib/persona')).filter((f) => f.endsWith('.mjs'));
  s.ok(files.length >= 3, '算法模块数量：' + files.length);
  for (const f of files) {
    const src = read('lib/persona/' + f);
    s.eq(/from 'node:fs'/.test(src), false, f + ' 不该有文件 IO');
    s.eq(src.includes('card-theme'), false, f + ' 不该引用卡片渲染');
    s.eq(/from '\..*play\//.test(src), false, f + ' 不该依赖玩法层');
  }
});

await s.t('日期键只允许一套实现（canonical: persona/time.mjs）', () => {
  const found = [];
  const scan = (rel) => {
    for (const f of readdirSync(join(ROOT, rel))) {
      const abs = join(ROOT, rel, f);
      const st = statSync(abs);
      if (st.isDirectory()) { scan(rel + '/' + f); continue; }
      if (!f.endsWith('.js') && !f.endsWith('.mjs')) continue;
      const src = readFileSync(abs, 'utf8');
      const re = /^\s*export function (dateKeyOf|dayKeyOf)\b/m;
      if (re.test(src)) found.push(rel + '/' + f);
    }
  };
  scan('lib');
  s.eq(found, ['lib/persona/time.mjs'], '定义处');
});

await s.t('写入/加锁只允许 data/io 与 paths/snapshot（防再造一份）', () => {
  const bad = [];
  const scan = (rel) => {
    for (const f of readdirSync(join(ROOT, rel))) {
      const abs = join(ROOT, rel, f);
      const st = statSync(abs);
      if (st.isDirectory()) { scan(rel + '/' + f); continue; }
      if (!f.endsWith('.js') && !f.endsWith('.mjs')) continue;
      if (rel === 'lib/data/io' || abs.endsWith(join('paths', 'snapshot.js'))) continue;
      const src = readFileSync(abs, 'utf8');
      // 只禁「直接覆盖写」；renameSync 是合法的移动/归档动作（birthday 归档、trash），不算重复实现
      if (/\bwriteFileSync\s*\(/.test(src)) bad.push(rel + '/' + f + ' (writeFileSync)');
      if (/function writeTextAtomic\b/.test(src)) bad.push(rel + '/' + f + ' (本地原子写)');
    }
  };
  scan('lib');
  s.eq(bad, [], '越层写盘');
});

await s.t('入口四件套齐全（官方规范）', () => {
  const src = read('lib/index.js');
  for (const must of ['export const name', 'export const inject', 'export { Config }', 'export async function apply']) {
    s.has(src, must, '缺 ' + must);
  }
});

await s.t('没有 eval / new Function / child_process', () => {
  const bad = [];
  const scan = (rel) => {
    for (const f of readdirSync(join(ROOT, rel))) {
      const abs = join(ROOT, rel, f);
      if (f === 'node_modules') continue;
      if (statSync(abs).isDirectory()) { scan(rel + '/' + f); continue; }
      if (!f.endsWith('.js')) continue;
      const src = readFileSync(abs, 'utf8');
      if (/\beval\s*\(/.test(src) || /new Function\s*\(/.test(src) || src.includes('node:child_process')) bad.push(rel + '/' + f);
    }
  };
  scan('lib');
  s.eq(bad, [], '违规');
});

await s.t('工具名清单、工厂清单、实际注册三者一致', async () => {
  const { ALL_TOOL_NAMES, TOOL_MAKERS } = await import('../../lib/tools/index.js');
  s.eq(TOOL_MAKERS.length, ALL_TOOL_NAMES.length, '工厂 vs 名字');
  const deps = {
    paths: { userData: '/tmp/x', registry: '/tmp/x/_registry.json' },
    registry: { kinds: {} },
    config: { ownerIds: [] },
  };
  const made = TOOL_MAKERS.map((m) => m.make(deps).name);
  s.eq(made.slice().sort(), ALL_TOOL_NAMES.slice().sort(), '实际注册 vs 清单');
});

await s.t('名字前缀与读写属性一致（读 read_/list_，写 write_/play_/data_）', async () => {
  const { TOOL_MAKERS } = await import('../../lib/tools/index.js');
  const deps = { paths: { userData: '/tmp/x', registry: '/tmp/x/_registry.json' }, registry: { kinds: {} }, config: { ownerIds: [] } };
  const WRITE_PREFIX = /^(write_|play_|data_)/;
  const READ_PREFIX = /^(read_|list_)/;
  for (const m of TOOL_MAKERS) {
    const t = m.make(deps);
    const looksWrite = WRITE_PREFIX.test(t.name);
    const looksRead = READ_PREFIX.test(t.name);
    s.ok(looksWrite || looksRead, t.name + ' 名字前缀不合规（应为 read_/list_/write_/play_/data_）');
    s.eq(looksWrite, m.write === true, t.name + ' 的 write 标记与名字前缀不符');
  }
});

s.done();
