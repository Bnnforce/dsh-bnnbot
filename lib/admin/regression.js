/**
 * admin/regression — 运行期「全量回归」
 *
 * 对应仓库里的 scripts/regression.mjs，但只能跑**运行期可执行**的部分：
 *   ① 运行期自检 12 项（复用 selftest）
 *   ② 真实数据冒烟（抽样每个数据类别、注册表落盘、扩展包任务、审计）
 *   ③ 内容读写闭环（cache 临时目录）
 *
 * 单元测试（test/unit）必须在仓库里跑：生产安装不带 test 目录，
 * 且 Android 上 process.execPath 是 linker64，插件内不能 spawn node。
 *
 * @module dsh-bnnbot/admin/regression
 */

import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { readJson, readText, listFiles } from '../data/io/read.js';
import { writeTextAtomic, removePath } from '../data/io/write.js';
import { readDir } from '../data/registry.js';
import { selfTest } from './selftest.js';
import { checkPaths } from './paths.js';
import { listLogs } from './logs.js';
import { appendAudit, readAudit } from './audit.js';

/**
 * 抽样读每个数据类别。
 *
 * @returns {{readable:number, empty:number, first:string, failed:string[]}}
 */
function sampleKinds(deps) {
  const kinds = Object.keys((deps.registry && deps.registry.kinds) || {});
  let readable = 0;
  let empty = 0;
  let first = '';
  const failed = [];
  for (const k of kinds) {
    try {
      const dir = readDir(deps, k);
      const files = listFiles(dir).filter((f) => /\.(md|json|jsonl|txt)$/.test(f));
      if (!files.length) { empty += 1; continue; }
      const text = readText(join(dir, files[0]), '');
      readable += 1;
      if (!first) first = k + '/' + files[0] + '（' + text.length + ' 字）';
    } catch {
      failed.push(k);
    }
  }
  return { readable, empty, first, failed };
}

/**
 * 跑运行期全量回归。
 *
 * @param {{paths:object, registry:object, scheduler?:object}} deps
 * @returns {{ok:boolean, passed:number, total:number, groups:Array<{name:string, items:Array<object>}>}}
 */
export function runRegression(deps) {
  const groups = [];

  // ① 运行期自检（12 项）
  const st = selfTest(deps);
  groups.push({ name: '运行期自检', items: st.items });

  // ② 真实数据冒烟
  const smoke = [];
  const add = (id, label, ok, detail) => smoke.push({ id, label, ok: ok === true, detail: String(detail || '') });

  const chk = (() => { try { return checkPaths(deps); } catch { return { ok: false, entries: 0, missing: [], invalid: [] }; } })();
  add('paths', '注册表条目全部落盘', chk.ok, chk.ok ? chk.entries + ' 条' : ('缺 ' + (chk.missing || []).length + ' 条'));

  const kinds = Object.keys((deps.registry && deps.registry.kinds) || {});
  add('kinds', '数据类别数', kinds.length >= 15, kinds.length + ' 类');

  const smp = sampleKinds(deps);
  add('sample', '抽样读取数据类别', smp.readable > 0, smp.readable + ' 类有数据' + (smp.empty ? '，' + smp.empty + ' 类为空' : '') + (smp.failed.length ? '，失败 ' + smp.failed.length : ''));
  if (smp.first) add('first', '样本内容', true, smp.first);

  // 扩展包任务可读
  let extCount = -1;
  try {
    const b = globalThis[Symbol.for('bnnbot.admin.v1')];
    extCount = b && b.tasks && typeof b.tasks.external === 'function' ? b.tasks.external().length : -1;
  } catch { extCount = -1; }
  add('extTasks', '扩展包任务可读', extCount >= 0, extCount >= 0 ? extCount + ' 个' : '管理桥不可用');

  // 日志
  const ll = (() => { try { return listLogs(deps); } catch { return { ok: false, items: [] }; } })();
  add('logs', '日志文件可读', ll.ok === true && (ll.items || []).length >= 0, (ll.items || []).length + ' 个文件');

  // 审计
  let auditOk = false;
  try {
    const mark = 'regression-' + Date.now();
    appendAudit(deps, { action: mark, by: 'panel', ok: true, detail: '全量回归' });
    auditOk = readAudit(deps, 20).some((x) => x.action === mark);
  } catch { auditOk = false; }
  add('audit', '审计可写可读', auditOk, auditOk ? '写一条再读回成功' : '失败');

  groups.push({ name: '真实数据冒烟', items: smoke });

  // ③ 内容读写闭环（cache 临时目录）
  const io = [];
  const addIo = (id, label, ok, detail) => io.push({ id, label, ok: ok === true, detail: String(detail || '') });
  const tmpDir = join(deps.paths.cache || deps.paths.userData, 'regression-' + Date.now());
  const tmpFile = join(tmpDir, 'probe.md');
  let w = { ok: false };
  let back = '';
  try {
    w = writeTextAtomic(tmpFile, '# regression' + String.fromCharCode(10));
    back = readText(tmpFile, '');
  } catch { /* 失败在下面记录 */ }
  addIo('write', '写临时文件', w.ok === true, tmpDir);
  addIo('read', '读回内容', back.indexOf('regression') >= 0, back.length + ' 字');
  try { removePath(tmpFile); } catch { /* 清理失败不报 */ }
  addIo('cleanup', '清理临时文件', !existsSync(tmpFile), existsSync(tmpFile) ? '残留' : '已删');
  groups.push({ name: '内容读写闭环', items: io });

  const all = groups.reduce((acc, g) => acc.concat(g.items), []);
  const passed = all.filter((x) => x.ok).length;
  return { ok: passed === all.length, passed, total: all.length, groups };
}
