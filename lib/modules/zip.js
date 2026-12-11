/**
 * modules/zip — 模块 zip 的打包与安全解压
 *
 * 为什么要自己写：系统 zip/unzip 不一定有，Node 只有 deflate 原语，
 * 且**安全校验必须在我们手里**（zip-slip / 压缩炸弹）。
 *
 * 支持：store(0) 与 deflate(8)，这是模块包的常见情形。
 *
 * @module dsh-bnnbot/modules/zip
 */

import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { mkdirSync } from 'node:fs';
import { writeBytesAtomic } from '../data/io/write.js';
import { join, dirname, normalize } from 'node:path';

/** 单包限制。 */
export const LIMITS = Object.freeze({
  maxFiles: 200,
  maxTotalBytes: 10 * 1024 * 1024,
  maxSingleBytes: 4 * 1024 * 1024,
});

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

/**
 * 读 zip 目录（中央目录）。
 *
 * @param {Buffer} buf
 * @returns {{ok:boolean, error?:string, entries?:Array<object>}}
 */
export function listZip(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= 0 && i > b.length - 66000; i -= 1) {
    if (b.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) return { ok: false, error: '不是合法 zip（找不到目录尾）' };
  const count = b.readUInt16LE(eocd + 10);
  const offset = b.readUInt32LE(eocd + 16);
  if (count > LIMITS.maxFiles) return { ok: false, error: '文件数超限（' + count + ' > ' + LIMITS.maxFiles + '）' };

  const entries = [];
  let p = offset;
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== SIG_CENTRAL) return { ok: false, error: '中央目录损坏' };
    const method = b.readUInt16LE(p + 10);
    const compSize = b.readUInt32LE(p + 20);
    const rawSize = b.readUInt32LE(p + 24);
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const localOffset = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    total += rawSize;
    if (rawSize > LIMITS.maxSingleBytes) return { ok: false, error: '单文件超限：' + name };
    if (total > LIMITS.maxTotalBytes) return { ok: false, error: '解压总大小超限' };
    entries.push({ name, method, compSize, rawSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { ok: true, entries };
}

/**
 * 路径安全校验（zip-slip / 绝对路径）。
 *
 * @param {string} name
 * @returns {{ok:boolean, error?:string, rel?:string}}
 */
export function safeEntryPath(name) {
  const raw = String(name || '').replace(/\\/g, '/');
  if (!raw) return { ok: false, error: '空文件名' };
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return { ok: false, error: '绝对路径不允许：' + raw };
  const norm = normalize(raw).replace(/\\/g, '/');
  if (norm.split('/').includes('..')) return { ok: false, error: '路径穿越不允许：' + raw };
  if (norm.startsWith('..')) return { ok: false, error: '路径穿越不允许：' + raw };
  return { ok: true, rel: norm };
}

/**
 * 解压到目录（已做全部安全检查）。
 *
 * @param {Buffer} buf
 * @param {string} destDir
 * @returns {{ok:boolean, error?:string, files?:number, bytes?:number}}
 */
export function extractZip(buf, destDir) {
  const listed = listZip(buf);
  if (!listed.ok) return listed;
  const b = buf;
  let files = 0;
  let bytes = 0;
  for (const e of listed.entries) {
    if (e.name.endsWith('/')) continue;
    const sp = safeEntryPath(e.name);
    if (!sp.ok) return { ok: false, error: sp.error };
    const p = e.localOffset;
    if (p + 30 > b.length || b.readUInt32LE(p) !== SIG_LOCAL) return { ok: false, error: '本地头损坏：' + e.name };
    const nameLen = b.readUInt16LE(p + 26);
    const extraLen = b.readUInt16LE(p + 28);
    const start = p + 30 + nameLen + extraLen;
    const raw = b.subarray(start, start + e.compSize);
    let data;
    try {
      data = e.method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
    } catch (err) {
      return { ok: false, error: '解压失败（' + e.name + '）：' + (err instanceof Error ? err.message : String(err)) };
    }
    if (data.length > LIMITS.maxSingleBytes) return { ok: false, error: '单文件解压后超限：' + e.name };
    const out = join(destDir, sp.rel);
    mkdirSync(dirname(out), { recursive: true });
    const w = writeBytesAtomic(out, data);
    if (!w.ok) return { ok: false, error: '写入失败（' + sp.rel + '）：' + w.error };
    files += 1;
    bytes += data.length;
  }
  return { ok: true, files, bytes };
}

/**
 * 打 zip（store 模式，简单可靠）。
 *
 * @param {Array<{name:string, data:Buffer|string}>} files
 * @returns {Buffer}
 */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(String(f.name), 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** CRC32 表。 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

/**
 * CRC32。
 *
 * @param {Buffer} buf
 * @returns {number}
 */
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
