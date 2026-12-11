/**
 * modules/state — 模块启用状态
 *
 * 落 `state/modules.json`：`{ version:1, disabled:['id',...] }`
 *
 * 为什么存「disabled」而不是「enabled」：新装模块默认**停用**（安全），
 * 只有显式启用过的才不在 disabled 里。
 *
 * @module dsh-bnnbot/modules/state
 */

import { join } from 'node:path';
import { readJson } from '../data/io/read.js';
import { writeJsonAtomic } from '../data/io/write.js';

/** 状态文件路径。 */
export function stateFile(deps) {
  return join(deps.paths.state, 'modules.json');
}

/** 读状态（读不到返回空）。 */
export function readState(deps) {
  const j = readJson(stateFile(deps), null);
  if (j && (Array.isArray(j.disabled) || Array.isArray(j.enabled))) {
    return {
      version: 1,
      disabled: Array.isArray(j.disabled) ? j.disabled.map(String) : [],
      enabled: Array.isArray(j.enabled) ? j.enabled.map(String) : [],
    };
  }
  return { version: 1, disabled: [], enabled: [] };
}

/**
 * 判断模块是否启用。
 *
 * @param {object} deps
 * @param {string} id
 * @param {{defaultEnabled?:boolean}} [opts] 内置模块可默认启用
 * @returns {boolean}
 */
export function isEnabled(deps, id, opts = {}) {
  const st = readState(deps);
  const sid = String(id);
  if (st.disabled.includes(sid)) return false;
  // 显式启用优先（用户点过就记在 enabled 里）
  if (st.enabled.includes(sid)) return true;
  return opts.defaultEnabled === true;
}

/**
 * 设置启用状态。
 *
 * @param {object} deps
 * @param {string} id
 * @param {boolean} enabled
 * @returns {{ok:boolean, error?:string}}
 */
export function setEnabled(deps, id, enabled) {
  const st = readState(deps);
  const sid = String(id);
  const disabled = enabled ? st.disabled.filter((x) => x !== sid) : Array.from(new Set(st.disabled.concat(sid)));
  const enabledList = enabled ? Array.from(new Set(st.enabled.concat(sid))) : st.enabled.filter((x) => x !== sid);
  const w = writeJsonAtomic(stateFile(deps), { version: 1, disabled, enabled: enabledList });
  return w.ok ? { ok: true } : { ok: false, error: w.error || '写入失败' };
}
