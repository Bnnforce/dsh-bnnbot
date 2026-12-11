#!/usr/bin/env node
/**
 * bump.mjs — 改版本 + 写 CHANGELOG（避免手工漏一条）
 *
 * 用法：node scripts/bump.mjs <版本> "<一句话摘要>"
 * 例：  node scripts/bump.mjs 0.38.0 "新增 read_cat_fact 工具"
 *
 * 改完记得把 package.json + CHANGELOG.md 同步到发布仓库，
 * 否则 check.mjs 会报「CHANGELOG 里找不到当前版本」。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

const version = process.argv[2];
const summary = process.argv[3] || '';
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('用法：node scripts/bump.mjs <x.y.z> "<摘要>"');
  process.exit(2);
}

const pkgPath = join(ROOT, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const prev = pkg.version;
pkg.version = version;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

const clPath = join(ROOT, 'CHANGELOG.md');
const cl = readFileSync(clPath, 'utf8');
const today = new Date().toISOString().slice(0, 10);
const entry = '## ' + version + ' — ' + today + '\n\n### ' + (summary || '变更') + '\n';
if (cl.includes('## ' + version + ' ')) {
  console.log('CHANGELOG 已有 ' + version + '，只改了 package.json');
} else {
  writeFileSync(clPath, cl.replace(/^# CHANGELOG\n/, '# CHANGELOG\n\n' + entry + '\n'), 'utf8');
  console.log('已写 CHANGELOG：' + version);
}
console.log('版本：' + prev + ' → ' + version);
console.log('');
console.log('下一步：');
console.log('  1) node scripts/check.mjs');
console.log('  2) 同步 package.json + CHANGELOG.md 到发布仓库');
