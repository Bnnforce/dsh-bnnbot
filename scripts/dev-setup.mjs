#!/usr/bin/env node
/**
 * dev-setup.mjs — 在支持软链的目录建开发副本并链接 DSH 内部依赖
 *
 * 为什么需要：本仓库不打包 @deepseek-ai/* 内部包（它们由 DSH 提供），
 * 裸克隆后直接 `node scripts/check.mjs` 会报 Cannot find package。
 *
 * 用法：
 *   node scripts/dev-setup.mjs [目标目录]
 *   默认目标：$HOME/.dsh/repos-dev/<repo 名>
 *
 * 之后在该目录里跑 check / test。
 */

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoName = basename(repoRoot);

/** 找 DSH 安装目录。 */
function dshRoot() {
  const candidates = [
    process.env.DSH_ROOT,
    '/data/user/0/com.dsharnessmobile.shell/files/usr/lib/node_modules/@deepseek-ai/dsh',
    '/usr/lib/node_modules/@deepseek-ai/dsh',
    '/usr/local/lib/node_modules/@deepseek-ai/dsh',
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  try {
    const p = execSync('node -e "console.log(require.resolve(\'@deepseek-ai/dsh/package.json\'))"', { encoding: 'utf8' }).trim();
    return dirname(p);
  } catch {
    return null;
  }
}

const dsh = dshRoot();
if (!dsh) {
  console.error('找不到 DSH 安装目录。请设置 DSH_ROOT 或先安装 dsh。');
  process.exit(1);
}

const target = process.argv[2] || join(homedir(), '.dsh', 'repos-dev', repoName);
console.log('仓库：' + repoRoot);
console.log('DSH：' + dsh);
console.log('目标：' + target);

rmSync(target, { recursive: true, force: true });
cpSync(repoRoot, target, {
  recursive: true,
  filter: (src) => !src.includes('/.git/') && !src.includes('/node_modules/'),
});

const scope = join(target, 'node_modules', '@deepseek-ai');
mkdirSync(scope, { recursive: true });
symlinkSync(dsh, join(scope, 'dsh'));
const nested = join(dsh, 'node_modules', '@deepseek-ai');
if (existsSync(nested)) {
  for (const name of readdirSync(nested)) symlinkSync(join(nested, name), join(scope, name));
}
console.log('依赖已链接。验证：');
console.log('  cd ' + target + ' && node scripts/check.mjs');
