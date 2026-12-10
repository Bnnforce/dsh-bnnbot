/**
 * life.test.mjs — 生活流（挑类型 / 渲染 / 落盘 / 跨天归档）
 *
 * 守住：深夜偏向 rest、连续重复降级、文案非空、行形状、跨天自动归档。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { pickKind, renderDetail, tickGroup, KINDS } from '../../lib/domain/life/index.js';
import { readLife } from '../../lib/data/kinds/life.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('life');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function build() {
  const ws = makeTempDir('lf-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 2, configs: 0, states: 1, logs: 0, caches: 0 },
    kinds: {
      life: { label: '生活流', path: 'content/life', format: 'jsonl-per-group', scope: 'group', writer: 'plugin', readable: true, writable: 'system', legacy: null },
      mood: { label: '逐日情感', path: 'content/mood', format: 'json-per-day', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
    },
    configs: {},
    states: { moodAxes: { label: '轴', path: 'state/mood-axes.json', writer: 'plugin', legacy: null } },
    logs: {}, caches: {},
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new' },
    },
  };
}

await s.t('pickKind：深夜（0-5 点）偏向 rest', () => {
  for (const h of [0, 2, 5]) s.eq(pickKind({ hour: h, rng: () => 0.9 }), 'rest', h + ' 点');
});

await s.t('pickKind：白天按权重挑，且一定在 KINDS 里', () => {
  for (const r of [0.1, 0.4, 0.6, 0.9]) {
    const k = pickKind({ hour: 14, rng: () => r });
    s.ok(KINDS.includes(k), 'r=' + r + ' → ' + k);
  }
});

await s.t('pickKind：最近 3 小时重复 ≥2 次降级 idle_think', () => {
  // rng 0.25 会先落到 check_time；最近两次也是 check_time → 必须降级
  const k = pickKind({ hour: 14, recentKinds: ['check_time', 'check_time'], rng: () => 0.25 });
  s.eq(k, 'idle_think', '降级');
});

await s.t('renderDetail：每类都有文案', () => {
  for (const k of KINDS) s.ok(String(renderDetail(k, { rng: () => 0.1 })).length > 0, k);
});

await s.t('tickGroup：写一行，读得回，带 mood', () => {
  const e = build();
  writeJsonAtomic(join(e.ud, 'state', 'mood-axes.json'), { valence: 0.6, arousal: 0.4, calm: 0.5, expressiveness: 0.5, playfulness: 0.5, rapport: 0.5, samples: 3 });
  const now = new Date(2026, 11, 10, 15, 0, 0).getTime();
  const r = tickGroup(e.deps, { groupId: GID, now, rng: () => 0.2 });
  s.eq(r.ok, true, 'ok');
  s.ok(KINDS.includes(r.activity), 'activity 合法');
  const read = readLife(e.deps, GID, 5);
  s.eq(read.count, 1, '一行');
  s.eq(read.items[0].activity, r.activity, '读得回');
  const raw = JSON.parse(readFileSync(join(e.ud, 'content', 'life', 'group_' + GID, 'today.jsonl'), 'utf8').trim());
  s.eq(raw.mood.mood, 0.6, 'mood 取自情感轴');
  s.eq(raw.hour, 15, 'hour');
});

await s.t('tickGroup：跨天时把 today.jsonl 归档到 archive/<昨天>.jsonl', () => {
  const e = build();
  const dir = join(e.ud, 'content', 'life', 'group_' + GID);
  mkdirSync(dir, { recursive: true });
  const y = new Date(2026, 11, 9, 20, 0, 0).getTime();
  writeFileSync(join(dir, 'today.jsonl'), JSON.stringify({ at: y, hour: 20, activity: 'rest', detail: '旧的一天' }) + '\n', 'utf8');

  const now = new Date(2026, 11, 10, 9, 0, 0).getTime();
  const r = tickGroup(e.deps, { groupId: GID, now, rng: () => 0.2 });
  s.eq(r.ok, true, 'ok');
  const arch = join(dir, 'archive', dayKeyOf(y) + '.jsonl');
  s.eq(existsSync(arch), true, '归档文件存在');
  const today = readFileSync(join(dir, 'today.jsonl'), 'utf8').trim().split('\n');
  s.eq(today.length, 1, '今天只剩新写的一条');
});

s.done();
