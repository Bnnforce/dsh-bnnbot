/**
 * write.js — 原子写（唯一实现）
 *
 * 为什么必须原子：QQ 消息随时可能触发写入，进程被系统杀掉是常态。
 * 直接 writeFileSync 到目标文件，断电/被杀会留下**半截 JSON**，
 * 下次读就变成「数据全丢」。
 *
 * 做法：写同目录临时文件 → fsync → rename（同设备 rename 是原子的）。
 * 目录也要 fsync，否则 rename 本身可能没落盘（ext4 上是真事）。
 *
 * @module dsh-bnnbot/data/io/write
 */

import {
  openSync, writeSync, fsyncSync, closeSync, renameSync, mkdirSync, unlinkSync, existsSync, writeFileSync, copyFileSync,
} from 'node:fs';
import { join, dirname, basename } from 'node:path';

/**
 * 原子写文本。
 *
 * @param {string} file 目标文件
 * @param {string} text 内容
 * @returns {{ok:boolean, file:string, bytes:number, error?:string}}
 */
export function writeTextAtomic(file, text) {
  const body = String(text ?? '');
  const dir = dirname(file);
  const tmp = join(dir, '.' + basename(file) + '.' + process.pid + '.' + Date.now() + '.tmp');
  let fd = -1;
  try {
    mkdirSync(dir, { recursive: true });
    fd = openSync(tmp, 'w');
    writeSync(fd, body);
    try { fsyncSync(fd); } catch { /* 某些文件系统不支持，忽略 */ }
    closeSync(fd);
    fd = -1;
    renameSync(tmp, file);
    try {
      const dfd = openSync(dir, 'r');
      try { fsyncSync(dfd); } catch { /* 忽略 */ }
      closeSync(dfd);
    } catch { /* 目录 fsync 失败不影响正确性，只影响崩溃一致性 */ }
    return { ok: true, file, bytes: Buffer.byteLength(body) };
  } catch (e) {
    if (fd >= 0) { try { closeSync(fd); } catch { /* 忽略 */ } }
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* 忽略 */ }
    return { ok: false, file, bytes: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 原子写 JSON（2 空格缩进 + 末尾换行，便于 diff）。 */
export function writeJsonAtomic(file, value) {
  let text;
  try {
    text = JSON.stringify(value, null, 2) + '\n';
  } catch (e) {
    return { ok: false, file, bytes: 0, error: 'JSON 序列化失败：' + (e instanceof Error ? e.message : String(e)) };
  }
  return writeTextAtomic(file, text);
}

/**
 * 追加一行（JSONL / 日志）。不是原子操作，但单行 append 在 POSIX 下足够安全。
 *
 * @returns {{ok:boolean, file:string, error?:string}}
 */
export function appendLine(file, line) {
  const text = String(line ?? '').replace(/[\r\n]+$/, '') + '\n';
  try {
    mkdirSync(dirname(file), { recursive: true });
    const fd = openSync(file, 'a');
    try {
      writeSync(fd, text);
      try { fsyncSync(fd); } catch { /* 忽略 */ }
    } finally {
      closeSync(fd);
    }
    return { ok: true, file };
  } catch (e) {
    return { ok: false, file, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 探测目录是否可写：写一个临时文件再删掉。
 *
 * 放在 io 层，是因为「写盘」只允许这一个入口（架构守卫会拦别处直接 writeFileSync）。
 *
 * @param {string} dir
 * @returns {boolean}
 */
export function probeWritable(dir) {
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(String(dir), '.write-probe-' + process.pid + '-' + Date.now());
    writeFileSync(file, 'x');
    unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * 移动文件（跨设备自动 copy+删）。
 *
 * 面板的「删除」与备份都用它 —— 统一入口，别处不许直接 rename/unlink。
 *
 * @param {string} src
 * @param {string} dst
 * @returns {{ok:boolean, error?:string}}
 */
export function movePath(src, dst) {
  try {
    mkdirSync(dirname(dst), { recursive: true });
    try {
      renameSync(src, dst);
    } catch (e) {
      if (e && e.code === 'EXDEV') {
        copyFileSync(src, dst);
        unlinkSync(src);
      } else {
        throw e;
      }
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 删除文件（不删目录，目录由调用方先确认空）。
 *
 * @param {string} file
 * @returns {{ok:boolean, error?:string}}
 */
export function removePath(file) {
  try {
    if (existsSync(file)) unlinkSync(file);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 写二进制文件（原子）。模块 zip 解压用。
 *
 * @param {string} file
 * @param {Buffer} buf
 * @returns {{ok:boolean, error?:string}}
 */
export function writeBytesAtomic(file, buf) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    writeFileSync(tmp, buf);
    renameSync(tmp, file);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
