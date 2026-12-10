/**
 * maintenance.test.mjs — 保留期清理（扫 / 干跑 / 真清理 / 不可清）
 *
 * 关键安全性质：没标 retentionDays 的条目**一个文件都不许动**；
 * 真清理是「移到 archive/trash」而不是删除。
 */

import { join } from 'node:path';
import { utimesSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic, writeTextAtomic } from '../../lib/data/io/write.js';
import { apply } from '../../lib/index.js';
import { ALL_TOOL_NAMES } from '../../lib/tools/index.js';
import { retentionTargets, scan, cleanup, TRASH_DIR } from '../../lib/data/maintenance.js';

const s = createSuite('maintenance');

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 10, 0, 0, 0);
const OLD = (NOW - 60 * DAY) / 1000; // 60 天前（秒）

const REG = {
  version: 1,
  counts: { kinds: 1, configs: 0, states: 0, logs: 2, caches: 1 },
  kinds: {
    points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'self', legacy: null, retentionDays: null },
  },
  configs: {}, states: {},
  logs: {
    oldLog: { path: 'logs/old.log', writer: 'extension', retentionDays: 30, legacy: null },
    freshLog: { path: 'logs/fresh.log', writer: 'extension', retentionDays: 30, legacy: null },
  },
  caches: {
    oldCache: { path: 'cache/old.json', writer: 'extension', retentionDays: 7, legacy: null },
  },
};

function build() {
  const ws = makeTempDir('maint-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), REG);
  writeTextAtomic(join(ud, 'logs', 'old.log'), 'x'.repeat(100));
  writeTextAtomic(join(ud, 'logs', 'fresh.log'), 'y'.repeat(50));
  writeTextAtomic(join(ud, 'cache', 'old.json'), 'z'.repeat(20));
  writeJsonAtomic(join(ud, 'content', 'points', 'A.json'), { balance: 1 });
  utimesSync(join(ud, 'logs', 'old.log'), OLD, OLD);
  utimesSync(join(ud, 'cache', 'old.json'), OLD, OLD);
  return {
    ws, ud,
    deps: { paths: { userData: ud }, registry: REG },
  };
}

const env = build();

await s.t('只把标了 retentionDays 的条目当目标', () => {
  const t = retentionTargets(REG);
  s.eq(t.map((x) => x.section + '.' + x.id).sort(), ['caches.oldCache', 'logs.freshLog', 'logs.oldLog'], '目标清单');
  s.ok(!t.some((x) => x.id === 'points'), 'kinds 不在目标里');
});

await s.t('scan：统计文件数、体积、过期数', () => {
  const p = scan(env.deps, NOW);
  s.eq(p.ok, true, 'ok');
  const old = p.items.find((x) => x.id === 'oldLog');
  const fresh = p.items.find((x) => x.id === 'freshLog');
  s.eq(old.expired, 1, '旧日志过期');
  s.eq(old.bytes, 100, '体积');
  s.eq(fresh.expired, 0, '新日志不过期');
  s.eq(p.expiredFiles, 2, '总共 2 个过期（日志+缓存）');
  s.eq(p.expiredBytes, 120, '过期总体积');
});

await s.t('scan 不碰没标保留期的数据（积分文件仍在）', () => {
  const p = scan(env.deps, NOW);
  s.eq(p.items.some((x) => x.id === 'points'), false, '不扫 points');
  s.eq(existsSync(join(env.ud, 'content', 'points', 'A.json')), true, '文件还在');
});

await s.t('dry-run：只报不动', () => {
  const r = cleanup(env.deps, { nowMs: NOW });
  s.eq(r.applied, false, 'applied');
  s.eq(r.moved, 0, 'moved');
  s.eq(existsSync(join(env.ud, 'logs', 'old.log')), true, '旧日志还在');
  s.eq(r.items.length, 2, '计划清理 2 条');
});

await s.t('apply：移到 archive/trash，不真删', () => {
  const r = cleanup(env.deps, { apply: true, nowMs: NOW });
  s.eq(r.ok, true, 'ok');
  s.eq(r.moved, 2, '移动 2 个');
  s.eq(r.movedBytes, 120, '移动体积');
  s.eq(existsSync(join(env.ud, 'logs', 'old.log')), false, '原位置没了');
  s.ok(r.trashDir.includes(TRASH_DIR.replace('archive/', '')), '归档目录含 trash');
  s.eq(existsSync(r.trashDir), true, '归档目录存在');
  const moved = readdirSync(r.trashDir, { recursive: true }).map(String).filter((f) => f.endsWith('.log') || f.endsWith('.json'));
  s.ok(moved.length >= 2, '归档里有文件：' + moved.join(','));
});

await s.t('apply 后：新文件与其它数据不受影响', () => {
  s.eq(existsSync(join(env.ud, 'logs', 'fresh.log')), true, '新日志还在');
  s.eq(existsSync(join(env.ud, 'content', 'points', 'A.json')), true, '积分还在');
});

await s.t('再跑一次：没有可清理的', () => {
  const r = cleanup(env.deps, { apply: true, nowMs: NOW });
  s.eq(r.moved, 0, 'moved');
});

// ── 工具层 ──
const got = [];
await apply(
  { tools: { register(t) { got.push(t); } }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
  { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: ['OWNER1'] },
);
const tool = got.find((t) => t.name === 'data_maintenance');

await s.t('工具已注册，工具总数 = 清单', () => {
  s.ok(tool, 'data_maintenance');
  s.eq(got.length, ALL_TOOL_NAMES.length, '注册数');
});

await s.t('工具：非主人被拒', async () => {
  const r = await tool.execute({ requested_by: 'SOMEONE' }, {});
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '只有主人', 'error');
});

await s.t('工具：默认 dry-run，apply=true 才动', async () => {
  // 把已注册的 fresh.log 改成过期（注册表里 logs 是「一条一个文件」，不接受游离文件）
  const f = join(env.ud, 'logs', 'fresh.log');
  writeTextAtomic(f, 'w'.repeat(30));
  utimesSync(f, OLD, OLD);
  const dry = await tool.execute({ requested_by: 'OWNER1' }, {});
  s.eq(dry.applied, false, 'dry applied');
  s.eq(dry.expiredFiles, 1, 'dry 报过期 1');
  s.eq(existsSync(f), true, 'dry 没动文件');
  const real = await tool.execute({ requested_by: 'OWNER1', apply: true }, {});
  s.eq(real.applied, true, 'apply applied');
  s.eq(real.moved, 1, 'apply moved');
  s.eq(existsSync(f), false, 'apply 后原位置没了');
});

s.done();
