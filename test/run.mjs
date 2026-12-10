#!/usr/bin/env node
/**
 * test/run.mjs — 跑全部单测
 *
 * ⚠️ 本机（Android/Termux）的 process.execPath 指向 linker64，也没有 sh，
 * 所以 **不能 spawn 子进程**。改为在当前进程内逐个 import：
 * 每个用例文件自己在结尾设置 process.exitCode，这里收集后汇总。
 *
 * 副作用：用例文件共享同一个进程（全局状态不分隔离）。
 * 因此每个用例文件必须自己建临时目录、不得依赖别的文件的全局变量。
 *
 * 用法：node test/run.mjs
 */

import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const UNIT = join(HERE, 'unit');

/**
 * 跑全部用例。
 *
 * @returns {Promise<{files:number, failed:number, ms:number}>}
 */
export async function runAllTests() {
  const files = readdirSync(UNIT).filter((f) => f.endsWith('.test.mjs')).sort();
  if (files.length === 0) {
    console.error('扫到 0 个测试文件 —— 判失败');
    process.exitCode = 1;
    return { files: 0, failed: 0, ms: 0 };
  }

  const started = Date.now();
  let failed = 0;
  for (const file of files) {
    process.exitCode = 0;
    try {
      await import(pathToFileURL(join(UNIT, file)).href);
    } catch (e) {
      console.error('加载失败 ' + file + ' :: ' + (e instanceof Error ? e.message : String(e)));
      failed += 1;
      continue;
    }
    if (process.exitCode) failed += 1;
  }

  const ms = Date.now() - started;
  console.log('');
  console.log('合计：' + (files.length - failed) + '/' + files.length + ' 个用例文件通过 · ' + ms + 'ms');
  process.exitCode = failed ? 1 : 0;
  return { files: files.length, failed, ms };
}

const invokedDirectly = String(process.argv[1] || '').endsWith('run.mjs');
if (invokedDirectly) await runAllTests();
