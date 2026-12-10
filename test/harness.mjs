/**
 * harness.mjs — 极简测试框架（不引第三方，手机端好跑）
 *
 * 约定：每个用例失败要能看出是哪一条、期望什么、实际什么。
 * 扫到 0 个用例 → 判失败（防止文件写错导致"全过"）。
 *
 * @module dsh-bnnbot/test/harness
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * 建一个 suite。
 *
 * @param {string} name
 */
export function createSuite(name) {
  let pass = 0;
  const fails = [];

  const api = {
    /**
     * 一个用例。fn 可以是 async；抛错即失败。
     *
     * @param {string} title
     * @param {() => any} fn
     */
    async t(title, fn) {
      try {
        await fn();
        pass += 1;
      } catch (e) {
        fails.push({ title, error: e instanceof Error ? e.message : String(e) });
        console.log('  ✗ ' + title + ' :: ' + (e instanceof Error ? e.message : String(e)));
      }
    },
    /** 断言相等。 */
    eq(actual, expected, what) {
      const a = JSON.stringify(actual);
      const b = JSON.stringify(expected);
      if (a !== b) throw new Error((what || '值') + ' 不符：期望 ' + b + '，实际 ' + a);
    },
    /** 断言为真。 */
    ok(v, what) {
      if (!v) throw new Error((what || '条件') + ' 不成立');
    },
    /** 断言包含子串。 */
    has(haystack, needle, what) {
      if (!String(haystack).includes(needle)) {
        throw new Error((what || '文本') + ' 不含 ' + JSON.stringify(needle) + '：' + String(haystack).slice(0, 200));
      }
    },
    /** 断言抛错且消息含某串。 */
    async throws(fn, needle, what) {
      let threw = null;
      try { await fn(); } catch (e) { threw = e; }
      if (!threw) throw new Error((what || '调用') + ' 本应抛错，实际没抛');
      if (needle && !String(threw.message).includes(needle)) {
        throw new Error((what || '错误信息') + ' 不含 ' + JSON.stringify(needle) + '：' + threw.message);
      }
      return threw;
    },
    /** 收尾：打印结果并设置退出码。 */
    done() {
      const total = pass + fails.length;
      console.log(name + '：' + pass + '/' + total + ' 通过');
      if (total === 0) {
        console.log('  ✗ 扫到 0 个用例 —— 判失败');
        process.exitCode = 1;
        return;
      }
      if (fails.length) process.exitCode = 1;
    },
  };
  return api;
}

/** 本进程建过的临时目录（退出时统一清）。 */
const tempDirs = new Set();
let exitHooked = false;

/**
 * 建临时目录，注册自动清理（进程退出时）。
 *
 * 注意：exit 监听只挂一次。每个临时目录挂一个监听会在第 11 个时报
 * MaxListenersExceededWarning（一套测试能建十几个临时目录）。
 *
 * @param {string} [prefix]
 * @returns {string}
 */
export function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), (prefix || 'bnnbot-test-')));
  tempDirs.add(dir);
  if (!exitHooked) {
    exitHooked = true;
    process.on('exit', () => {
      for (const d of tempDirs) {
        try { rmSync(d, { recursive: true, force: true }); } catch { /* 清理失败不影响结果 */ }
      }
    });
  }
  return dir;
}
