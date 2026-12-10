/**
 * lock.js — 文件锁（跨进程互斥）
 *
 * 用 O_EXCL 创建锁文件。拿不到就短等重试；超过 staleMs 视为僵尸锁，删掉重抢。
 *
 * 为什么需要：定时任务（任务中心 tick=1s）和消息处理可能同时写同一个 kind，
 * 「读-改-写」并发会丢更新。
 *
 * @module dsh-bnnbot/data/io/lock
 */

import { openSync, closeSync, unlinkSync, statSync, writeSync, mkdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

function lockPathOf(target) {
  return join(dirname(target), '.' + basename(target) + '.lock');
}

function tryAcquire(lockFile) {
  try {
    const fd = openSync(lockFile, 'wx');
    try { writeSync(fd, String(process.pid) + ' ' + Date.now()); } catch { /* 忽略 */ }
    closeSync(fd);
    return true;
  } catch (e) {
    if (e && e.code === 'EEXIST') return false;
    throw e;
  }
}

function lockAge(lockFile) {
  try { return Date.now() - statSync(lockFile).mtimeMs; } catch { return 0; }
}

/**
 * 在锁内执行 fn。
 *
 * @param {string} target 被保护的文件路径（锁文件 = 同目录 .<名>.lock）
 * @param {() => any} fn 临界区
 * @param {{staleMs?:number, timeoutMs?:number, retryMs?:number}} [opts]
 * @returns {Promise<any>} fn 的返回值
 */
export async function withLock(target, fn, opts = {}) {
  const lockFile = lockPathOf(target);
  // 锁文件跟目标同目录：目录不存在就先建，否则 openSync 直接 ENOENT（踩过）
  try { mkdirSync(dirname(lockFile), { recursive: true }); } catch { /* 建不出来就让下面的 openSync 报错 */ }
  const staleMs = opts.staleMs ?? 10000;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const retryMs = opts.retryMs ?? 20;
  const deadline = Date.now() + timeoutMs;
  let acquired = false;

  while (Date.now() <= deadline) {
    if (tryAcquire(lockFile)) { acquired = true; break; }
    if (lockAge(lockFile) > staleMs) {
      try { unlinkSync(lockFile); } catch { /* 别人先删了 */ }
      continue;
    }
    await new Promise((r) => setTimeout(r, retryMs));
  }

  if (!acquired) {
    const err = new Error('等锁超时：' + lockFile);
    err.code = 'LOCK_TIMEOUT';
    throw err;
  }

  try {
    return await fn();
  } finally {
    try { unlinkSync(lockFile); } catch { /* 已释放 */ }
  }
}
