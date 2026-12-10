/**
 * valid.js — 输入校验小工具
 *
 * 所有对外输入（工具参数、配置、文件名）都先过这里，不做「大概不会出错」的假设。
 *
 * @module dsh-bnnbot/shared/valid
 */

/**
 * 安全相对路径：拒绝绝对路径、盘符、.. 穿越、空段、控制字符。
 *
 * @param {unknown} input
 * @returns {string} 规范化后的相对路径
 * @throws {Error} 不合法时
 */
export function assertRelPath(input) {
  const s = String(input ?? '').trim().replace(/\\/g, '/');
  if (!s) throw new Error('路径不能为空');
  if (s.startsWith('/')) throw new Error('不许用绝对路径：' + s);
  if (/^[A-Za-z]:/.test(s)) throw new Error('不许用盘符路径：' + s);
  if (/[\u0000-\u001f]/.test(s)) throw new Error('路径含控制字符');
  const parts = s.split('/');
  for (const p of parts) {
    if (!p || p === '.' || p === '..') throw new Error('路径不许含空段或 ..：' + s);
  }
  return parts.join('/');
}

/**
 * 安全 id：字母数字下划线短横，长度 1..64。用于 openid / 群号 / kind 名。
 *
 * @param {unknown} input
 * @param {string} [field]
 * @returns {string}
 */
export function assertId(input, field) {
  const s = String(input ?? '').trim();
  const name = field || 'id';
  if (!s) throw new Error(name + ' 不能为空');
  if (s.length > 64) throw new Error(name + ' 太长（>64）');
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error(name + ' 只能含字母数字下划线短横：' + s);
  return s;
}

/** 有限数字，带范围。 */
export function assertNumber(input, field, min, max) {
  const n = Number(input);
  if (!Number.isFinite(n)) throw new Error((field || '值') + ' 必须是数字');
  if (min !== undefined && n < min) throw new Error((field || '值') + ' 不能小于 ' + min);
  if (max !== undefined && n > max) throw new Error((field || '值') + ' 不能大于 ' + max);
  return n;
}

/** 非空字符串，带最大长度。 */
export function assertText(input, field, maxLen) {
  const s = String(input ?? '');
  if (!s.trim()) throw new Error((field || '文本') + ' 不能为空');
  const limit = maxLen || 20000;
  if (s.length > limit) throw new Error((field || '文本') + ' 超过 ' + limit + ' 字');
  return s;
}
