/**
 * persona-events.test.mjs — 消息事件 → 情绪轴 / 关系分
 *
 * 守住：
 *   ① 情绪轴会被推进并落盘（六轴 + samples）
 *   ② 15 秒节流：短时间内连发只落一次盘
 *   ③ 关系分：messageCount 累加、firstMetAt 只写一次、**不猜 score**
 *   ④ 事件总线上真的注册了这两个 handler
 */

import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { createBus } from '../../lib/events/bus.js';
import { registerHandlers } from '../../lib/events/index.js';
import { createMoodHandler, createRelationHandler, MOOD_MIN_INTERVAL_MS } from '../../lib/events/handlers/persona.js';

const s = createSuite('persona-events');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UID = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function build() {
  const ws = makeTempDir('pe-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 3, configs: 0, states: 2, logs: 0, caches: 0 },
    kinds: {
      history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      members: { label: '台账', path: 'content/members', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      relationsScores: { label: '关系分', path: 'content/relations/scores', format: 'json-per-group-map', scope: 'group', writer: 'plugin', readable: true, writable: 'system', legacy: null },
      mood: { label: '逐日情感', path: 'content/mood', format: 'json-per-day', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
    },
    configs: {},
    states: {
      moodAxes: { label: '情感轴', path: 'state/mood-axes.json', format: 'json', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
      pathsSnapshot: { label: '路径快照', path: 'state/paths.snapshot.json', format: 'json', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
    },
    logs: {},
    caches: {},
  });
  return {
    ws,
    ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new', relations: {} },
    },
  };
}

const env = build();
const axesFile = join(env.ud, 'state', 'mood-axes.json');
const scoresFile = join(env.ud, 'content', 'relations', 'scores', GID + '.json');

await s.t('情绪轴：一条消息后落盘，含六轴 + samples', async () => {
  const h = createMoodHandler(env.deps, { intervalMs: 0, now: () => 1000 });
  await h({ groupId: GID, senderId: UID, text: '今天心情很好，很顺利', ts: 1000 });
  s.ok(existsSync(axesFile), '文件已写');
  const saved = JSON.parse(readFileSync(axesFile, 'utf8'));
  for (const k of ['valence', 'arousal', 'calm', 'expressiveness', 'playfulness', 'rapport']) {
    s.ok(typeof saved[k] === 'number', k + ' 是数字');
  }
  s.eq(saved.samples, 1, 'samples=1');
  s.ok(saved.valence > 0.5, '正向文本让 valence 上移（实际 ' + saved.valence + '）');
});

await s.t('情绪轴：15 秒节流（短时间连发只落一次）', async () => {
  const h = createMoodHandler(env.deps, { now: () => 2000 });
  await h({ groupId: GID, senderId: UID, text: '开心', ts: 2000 });
  const first = JSON.parse(readFileSync(axesFile, 'utf8'));
  await h({ groupId: GID, senderId: UID, text: '开心', ts: 2100 });
  const second = JSON.parse(readFileSync(axesFile, 'utf8'));
  s.eq(second.samples, first.samples, '窗口内没重复落盘');
  await h({ groupId: GID, senderId: UID, text: '开心', ts: 2000 + MOOD_MIN_INTERVAL_MS + 1 });
  const third = JSON.parse(readFileSync(axesFile, 'utf8'));
  s.eq(third.samples, first.samples + 1, '过了窗口才推进');
});

await s.t('关系分：messageCount 累加，firstMetAt 只写一次，不猜 score', async () => {
  const h = createRelationHandler(env.deps);
  await h({ groupId: GID, senderId: UID, text: '第一条', ts: 1000 });
  const one = JSON.parse(readFileSync(scoresFile, 'utf8'))[UID];
  s.eq(one.messageCount, 1, '计数=1');
  s.eq(one.score, 0, '没有加分（不猜分）');
  s.eq(one.firstMetAt, 1000, '首次见面时间');
  s.eq(one.level, 'L0', '等级按分数算');

  await h({ groupId: GID, senderId: UID, text: '第二条', ts: 2000 });
  const two = JSON.parse(readFileSync(scoresFile, 'utf8'))[UID];
  s.eq(two.messageCount, 2, '计数=2');
  s.eq(two.firstMetAt, 1000, '首次见面时间不变');
  s.eq(two.score, 0, '仍然不猜分');
});

await s.t('总线：message 事件真的命中人格两个 handler', async () => {
  const env2 = build();
  const bus = createBus();
  registerHandlers(bus, env2.deps);
  const r = await bus.emit('message', { groupId: GID, senderId: UID, senderName: '甲', text: '你好', ts: Date.now() });
  s.eq(r.ok, true, 'ok');
  s.ok(r.handled >= 4, '至少 4 个 handler（存档/台账/情绪/关系），实际 ' + r.handled);
  s.ok(existsSync(join(env2.ud, 'content', 'relations', 'scores', GID + '.json')), '关系分落盘');
  s.ok(existsSync(join(env2.ud, 'state', 'mood-axes.json')), '情绪轴落盘');
});

s.done();
