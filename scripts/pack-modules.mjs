#!/usr/bin/env node
/**
 * pack-modules.mjs — 把官方模块打成 zip（供模块市场分发）
 *
 * 用法：
 *   node scripts/pack-modules.mjs               # 全部
 *   node scripts/pack-modules.mjs play-dice     # 指定
 *   node scripts/pack-modules.mjs --out /path   # 指定输出目录
 *
 * 产出：dist/modules/<id>.zip + dist/modules/index.json
 */

import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { makeZip } from '../lib/modules/zip.js';
import { parseProp } from '../lib/modules/scan.js';
import { writeBytesAtomic, writeTextAtomic } from '../lib/data/io/write.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const OFFICIAL = join(ROOT, 'modules', 'official');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : join(ROOT, 'dist', 'modules');
const only = args.filter((a) => !a.startsWith('--') && a !== outIdx && a !== outDir).filter((a) => !a.startsWith('/'));

if (!existsSync(OFFICIAL)) { console.error('找不到 modules/official'); process.exit(1); }
mkdirSync(outDir, { recursive: true });

/** 递归收集文件。 */
function walk(dir, base, out) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const rel = base ? base + '/' + name : name;
    const st = statSync(full);
    if (st.isDirectory()) walk(full, rel, out);
    else if (/.(mjs|js|json|md|prop|txt|png|jpg|webp)$/i.test(name)) out.push({ name: rel, data: readFileSync(full) });
  }
  return out;
}

const index = { version: 1, generatedAt: new Date().toISOString(), modules: [] };
const targets = readdirSync(OFFICIAL).filter((n) => statSync(join(OFFICIAL, n)).isDirectory());
let packed = 0;

for (const id of targets) {
  if (only.length && !only.includes(id)) continue;
  const dir = join(OFFICIAL, id);
  const propFile = join(dir, 'module.prop');
  if (!existsSync(propFile)) { console.warn('跳过（缺 module.prop）：' + id); continue; }
  const meta = parseProp(readFileSync(propFile, 'utf8'));
  const files = walk(dir, '', []);
  const zip = makeZip(files);
  const out = join(outDir, id + '.zip');
  const w = writeBytesAtomic(out, zip);
  if (!w.ok) { console.error('写失败：' + id + ' ' + w.error); continue; }
  packed += 1;
  index.modules.push({
    id: meta.id || id,
    name: meta.name || id,
    version: meta.version || '0.0.0',
    apiVersion: Number(meta.apiVersion) || 1,
    author: meta.author || '',
    description: meta.description || '',
    requires: meta.requires || '',
    file: basename(out),
    bytes: zip.length,
    files: files.length,
  });
  console.log('打包 ' + id + ' → ' + basename(out) + '（' + files.length + ' 文件 / ' + Math.round(zip.length / 1024) + ' KB）');
}

writeTextAtomic(join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log('');
console.log('共 ' + packed + ' 个模块 → ' + outDir);
console.log('清单：' + join(outDir, 'index.json'));
