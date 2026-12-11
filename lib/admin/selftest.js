/**
 * admin/selftest — 运行期回归自检（面板「系统 › 自测」）
 *
 * 和 diagnose 的区别：diagnose 只读检查；自检会**真的做一遍操作**
 * （读真实数据、临时目录读写、写审计），确认链路是通的。
 *
 * 测试数据隔离：临时文件写在 cache 目录下，跑完即删，不碰真实数据。
 *
 * @module dsh-bnnbot/admin/selftest
 */

import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { readJson, readText, listFiles } from '../data/io/read.js';
import { writeTextAtomic, probeWritable, removePath } from '../data/io/write.js';
import { readDir } from '../data/registry.js';
import { appendAudit, readAudit } from './audit.js';
import { checkPaths } from './paths.js';
import { listLogs } from './logs.js';

/**
 * 跑一遍回归自检。
 *
 * @param {{paths:object, registry:object, scheduler?:object, config?:object}} deps
 * @returns {{ok:boolean, passed:number, total:number, items:Array<{id:string,label:string,ok:boolean,detail:string}>}}
 */
export function selfTest(deps, opts = {}) {
  const items = [];
  const offline = opts.offline === true;
  const add = (id, label, ok, detail, skip) => items.push({ id, label, ok: skip === true ? true : ok === true, skipped: skip === true, detail: String(detail || '') });
  const skipIf = (id, label, skip, detail) => { if (skip) add(id, label, true, detail || '临时环境跳过', true); return skip; };

  // ① 注册表
  const kinds = Object.keys((deps.registry && deps.registry.kinds) || {});
  add('registry', '注册表已加载', kinds.length > 0, kinds.length + ' 类数据');

  // ② 路径一致
  let chk = { ok: false, entries: 0, missing: [], invalid: [] };
  try { chk = checkPaths(deps); } catch { /* 保持失败态 */ }
  skipIf('paths', '数据路径一致', offline && !chk.ok, '临时工作区无数据目录');
  if (!offline) add('paths', '数据路径一致', chk.ok, chk.ok ? chk.entries + ' 条全部落盘' : ('缺 ' + (chk.missing || []).length + ' / 非法 ' + (chk.invalid || []).length));

  // ③ 可写
  add('write', '数据根可写', probeWritable(deps.paths.userData), deps.paths.userData);

  // ④ 读真实数据
  let readOk = false;
  let readDetail = '没有可读样本';
  try {
    for (const kind of ['people', 'memory', 'taste', 'diary']) {
      const dir = readDir(deps, kind);
      const files = listFiles(dir).filter((f) => /\.(md|json|jsonl)$/.test(f));
      if (!files.length) continue;
      const text = readText(join(dir, files[0]), '');
      readOk = true;
      readDetail = kind + '/' + files[0] + '（' + text.length + ' 字）';
      break;
    }
  } catch (e) { readDetail = '读取失败：' + (e instanceof Error ? e.message : String(e)); }
  skipIf('read', '能读真实数据', offline && !readOk, '临时工作区无样本');
  if (!offline) add('read', '能读真实数据', readOk, readDetail);

  // ⑤ io 读写闭环（cache 临时目录，跑完删）
  let ioOk = false;
  let ioDetail = '';
  const tmpDir = join(deps.paths.cache || deps.paths.userData, 'selftest-' + Date.now());
  const tmpFile = join(tmpDir, 'probe.md');
  try {
    const w = writeTextAtomic(tmpFile, '# selftest\n');
    const back = readText(tmpFile, '');
    ioOk = w.ok === true && back.includes('selftest');
    ioDetail = ioOk ? '写→读 闭环正常' : '写入或读回失败';
  } catch (e) { ioDetail = '失败：' + (e instanceof Error ? e.message : String(e)); }
  try { removePath(tmpFile); } catch { /* 清理失败不报错 */ }
  add('io', '读写闭环', ioOk, ioDetail);

  // ⑥ 任务状态
  let taskOk = false;
  let taskDetail = 'state/tasks.json 不存在';
  try {
    const f = join(deps.paths.state, 'tasks.json');
    if (existsSync(f)) {
      const j = readJson(f, null);
      taskOk = !!(j && j.tasks);
      taskDetail = taskOk ? Object.keys(j.tasks).length + ' 个任务状态可解析' : '内容不合法';
    }
  } catch (e) { taskDetail = '解析失败：' + (e instanceof Error ? e.message : String(e)); }
  skipIf('tasks', '任务状态可解析', offline && !taskOk, '临时工作区没有 tasks.json');
  if (!offline) add('tasks', '任务状态可解析', taskOk, taskDetail);

  // ⑦ 调度器
  const started = deps.scheduler ? deps.scheduler.isStarted() === true : false;
  add('scheduler', '调度器运行中', started, started ? '任务数 ' + (deps.scheduler.list ? deps.scheduler.list().length : '?') : '未启动');

  // ⑧ 事件桥
  let bridgeOk = false;
  try { bridgeOk = !!globalThis[Symbol.for('bnnbot.events.v1')]; } catch { bridgeOk = false; }
  add('events', '事件桥已挂', bridgeOk, bridgeOk ? '扩展包可投递事件' : '桥不存在');

  // ⑨ 审计链路
  let auditOk = false;
  let auditDetail = '';
  try {
    const mark = 'selftest-' + Date.now();
    appendAudit(deps, { action: mark, by: 'selftest', ok: true, detail: '运行期自测' });
    auditOk = readAudit(deps, 20).some((x) => x.action === mark);
    auditDetail = auditOk ? '写一条再读回成功' : '写成功但没读回';
  } catch (e) { auditDetail = '失败：' + (e instanceof Error ? e.message : String(e)); }
  add('audit', '审计链路', auditOk, auditDetail);

  // ⑩ 日志可读
  let logDetail = '日志目录不可用';
  let logOk = false;
  try {
    const ll = listLogs(deps);
    logOk = ll.ok === true;
    logDetail = logOk ? ((ll.items || []).length + ' 个日志文件') : '读取失败';
  } catch (e) { logDetail = '失败：' + (e instanceof Error ? e.message : String(e)); }
  add('logs', '日志可读', logOk, logDetail);

  // ⑪ 扩展包
  const ext = join(deps.paths.dataRoot, 'extension-packs', 'bnn-custom', 'qqbot-pack.json');
  skipIf('ext', '扩展包已就位', offline && !existsSync(ext), '临时工作区没有扩展包');
  if (!offline) add('ext', '扩展包已就位', existsSync(ext), ext);

  // ⑫ 管理桥能力齐全
  let capOk = false;
  let capDetail = '';
  try {
    const b = globalThis[Symbol.for('bnnbot.admin.v1')];
    const groups = ['tasks', 'paths', 'status', 'content', 'logs', 'test', 'audit', 'caps'];
    const missing = groups.filter((g) => !b || !b[g]);
    capOk = missing.length === 0;
    capDetail = capOk ? groups.length + ' 组能力齐全' : ('缺 ' + missing.join(','));
  } catch (e) { capDetail = '失败：' + (e instanceof Error ? e.message : String(e)); }
  add('caps', '管理桥能力齐全', capOk, capDetail);

  const counted = items.filter((x) => !x.skipped);
  const passed = counted.filter((x) => x.ok).length;
  return { ok: passed === counted.length, passed, total: counted.length, skipped: items.length - counted.length, items };
}
