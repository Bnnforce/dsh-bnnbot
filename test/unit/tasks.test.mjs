/**
 * tasks.test.mjs — 任务中心（调度器 + 状态落盘 + 配置）
 *
 * 守住：默认两任务、手动执行落盘、周期下限、开关生效、start/stop 不泄漏定时器。
 */

import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { createScheduler } from '../../lib/tasks/scheduler.js';
import { TASK_DEFS, TASK_IDS } from '../../lib/tasks/defs.js';

const s = createSuite('tasks');

const KINDS = {
  logs: { label: '日志', path: 'logs', format: 'jsonl-per-day', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null, retentionDays: 30 },
  caches: { label: '缓存', path: 'cache', format: 'json', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null, retentionDays: 7 },
};

function build() {
  const ws = makeTempDir('tk-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 0, configs: 0, states: 1, logs: 1, caches: 1 },
    kinds: {}, configs: {},
    states: {
      tasksState: { label: '任务调度状态', path: 'state/tasks.json', writer: 'plugin', legacy: null },
    },
    logs: { extEvents: KINDS.logs },
    caches: { pointsIndex: KINDS.caches },
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new' },
      logger: { info() {}, warn() {}, error() {}, debug() {} },
    },
  };
}

const env = build();

await s.t('任务清单固定（5 个）', () => {
  s.eq(TASK_IDS, ['memory_gc', 'chronicle', 'diary', 'life', 'storage_scan'], 'ids');
  s.ok(TASK_DEFS.every((d) => d.defaultEveryMs >= d.minEveryMs), '默认周期不小于下限');
});

await s.t('list：返回开关/周期/上次结果', () => {
  const sc = createScheduler(env.deps);
  const list = sc.list();
  s.eq(list.length, 5, '5 个');
  s.eq(list[0].enabled, true, '默认启用');
  s.eq(list[0].lastRunAt, 0, '没跑过');
  s.eq(list[0].ownerOnly, true, 'memory_gc 仅主人');
});

await s.t('runNow：执行并落盘状态', async () => {
  const sc = createScheduler(env.deps, { now: () => 1_800_000_000_000 });
  const r = await sc.runNow('storage_scan');
  s.eq(r.ok, true, 'ok');
  s.eq(r.id, 'storage_scan', 'id');
  const file = join(env.ud, 'state', 'tasks.json');
  s.eq(existsSync(file), true, '状态文件已写');
  const st = JSON.parse(readFileSync(file, 'utf8'));
  s.eq(st.tasks.storage_scan.lastResult, 'ok', '记录 ok');
  s.eq(st.tasks.storage_scan.lastRunAt, 1_800_000_000_000, '记录时间');
});

await s.t('runNow：未知任务报错', async () => {
  const sc = createScheduler(env.deps);
  const r = await sc.runNow('nope');
  s.eq(r.ok, false, '不 ok');
  s.eq(r.error, '未知任务', 'error');
});

await s.t('configure：周期低于下限被拒', () => {
  const sc = createScheduler(env.deps);
  const r = sc.configure('memory_gc', { everyMs: 1000 });
  s.eq(r.ok, false, '拒了');
  s.ok(String(r.error).includes('不能小于'), '有说明');
});

await s.t('configure：停用后 list 显示已停，且可改回', () => {
  const sc = createScheduler(env.deps);
  const r1 = sc.configure('storage_scan', { enabled: false });
  s.eq(r1.ok, true, '改成功');
  s.eq(sc.list().find((t) => t.id === 'storage_scan').enabled, false, '已停');
  const r2 = sc.configure('storage_scan', { enabled: true, everyMs: 600_000 });
  s.eq(r2.ok, true, '改回');
  const t = sc.list().find((x) => x.id === 'storage_scan');
  s.eq(t.enabled, true, '启用');
  s.eq(t.everyMs, 600_000, '周期生效');
});

await s.t('start/stop：不泄漏定时器（用假 setTimeout 计数）', () => {
  const env2 = build();
  let created = 0;
  let cleared = 0;
  const sc = createScheduler(env2.deps, {
    setTimeoutFn: () => { created += 1; return { unref() {} }; },
    clearTimeoutFn: () => { cleared += 1; },
  });
  sc.start();
  s.eq(created, 5, '五个任务各排一次');
  sc.stop();
  s.eq(cleared, 5, 'stop 清掉五个');
  sc.start();
  s.eq(created, 10, '可再次启动');
  sc.stop();
});

await s.t('start 重复调用不重复排期', () => {
  const env3 = build();
  let created = 0;
  const sc = createScheduler(env3.deps, { setTimeoutFn: () => { created += 1; return { unref() {} }; }, clearTimeoutFn: () => {} });
  sc.start();
  sc.start();
  s.eq(created, 5, '只排一轮');
  sc.stop();
});

s.done();
