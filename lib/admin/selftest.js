/**
 * admin/selftest — 运行期自测（面板「诊断 › 测试」）
 *
 * 和 diagnose 的区别：diagnose 只读检查；自测会**真的做一遍操作**
 * （读一条数据、写探测、写一条审计），确认链路是通的。
 *
 * @module dsh-bnnbot/admin/selftest
 */

import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { readJson, readText, listFiles } from '../data/io/read.js';
import { probeWritable } from '../data/io/write.js';
import { readDir } from '../data/registry.js';
import { appendAudit, readAudit } from './audit.js';

/**
 * 跑一遍自测。
 *
 * @param {{paths:object, registry:object, scheduler?:object}} deps
 * @returns {{ok:boolean, items:Array<{id:string,label:string,ok:boolean,detail:string}>}}
 */
export function selfTest(deps) {
  const items = [];
  const add = (id, label, ok, detail) => items.push({ id, label, ok: ok === true, detail: String(detail || '') });

  // ① 注册表
  const kinds = Object.keys((deps.registry && deps.registry.kinds) || {});
  add('registry', '注册表已加载', kinds.length > 0, kinds.length + ' 类数据');

  // ② 读一条真实数据（群记忆或小传）
  let readOk = false;
  let readDetail = '没有可读样本';
  try {
    const dir = readDir(deps, 'people');
    const files = listFiles(dir).filter((f) => f.endsWith('.md'));
    if (files.length) {
      const text = readText(join(dir, files[0]), '');
      readOk = text.length > 0;
      readDetail = '读了 people/' + files[0] + '（' + text.length + ' 字）';
    }
  } catch (e) { readDetail = '读取失败：' + (e instanceof Error ? e.message : String(e)); }
  add('read', '能读一条真实数据', readOk, readDetail);

  // ③ 写探测
  const writable = probeWritable(deps.paths.userData);
  add('write', '数据根可写', writable, deps.paths.userData);

  // ④ 任务状态可解析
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
  add('tasks', '任务状态可解析', taskOk, taskDetail);

  // ⑤ 审计可写可读
  let auditOk = false;
  let auditDetail = '';
  try {
    const mark = 'selftest-' + Date.now();
    appendAudit(deps, { action: mark, by: 'selftest', ok: true, detail: '运行期自测' });
    const rows = readAudit(deps, 20);
    auditOk = rows.some((x) => x.action === mark);
    auditDetail = auditOk ? '写一条再读回成功' : '写成功但没读回';
  } catch (e) { auditDetail = '失败：' + (e instanceof Error ? e.message : String(e)); }
  add('audit', '审计链路', auditOk, auditDetail);

  // ⑥ 扩展包就位
  const ext = join(deps.paths.dataRoot, 'extension-packs', 'bnn-custom', 'qqbot-pack.json');
  add('ext', '扩展包已就位', existsSync(ext), ext);

  return { ok: items.every((x) => x.ok), items };
}
