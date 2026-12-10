/**
 * generation.test.mjs — 群史 / 日记 / 生成任务
 *
 * 守住：场次切分正确、事件按 id 去重、LLM 失败不覆盖旧叙述、素材太少不硬写、任务清单含四个。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { buildSessions, buildNarrativePrompt, refreshGroup, SESSION_GAP_MS } from '../../lib/domain/chronicle/index.js';
import { generateDiary } from '../../lib/domain/diary/index.js';
import { readEvents, readChronicle } from '../../lib/data/kinds/chronicle.js';
import { readDiary } from '../../lib/data/kinds/diary.js';
import { TASK_IDS } from '../../lib/tasks/defs.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('generation');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const U1 = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const U2 = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

function build() {
  const ws = makeTempDir('gn-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 4, configs: 0, states: 1, logs: 0, caches: 0 },
    kinds: {
      history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      chronicle: { label: '群史', path: 'content/chronicle', format: 'markdown', scope: 'group', writer: 'plugin', readable: true, writable: 'system', legacy: null },
      diary: { label: '日记', path: 'content/diary', format: 'markdown', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
      members: { label: '台账', path: 'content/members', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
    },
    configs: {},
    states: { tasksState: { label: '任务', path: 'state/tasks.json', writer: 'plugin', legacy: null } },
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

function fakeCtx(text) {
  return { get: () => ({
    async listProviders() { return [{ id: 'p' }]; },
    async listModels() { return [{ id: 'm' }]; },
    stream() {
      return (async function* gen() {
        yield { type: 'reasoning-delta', text: '想' };
        if (text === null) yield { type: 'text-delta', text: '' };
        else yield { type: 'text-delta', text };
      })();
    },
  }) };
}

function writeHistory(env, date, rows) {
  const dir = join(env.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, date + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}

await s.t('buildSessions：间隔超过 30 分钟切成两场', () => {
  const rows = [
    { s: U1, t: NOW, x: 'a' }, { s: U1, t: NOW + 60_000, x: 'b' }, { s: U2, t: NOW + 120_000, x: 'c' },
    { s: U2, t: NOW + SESSION_GAP_MS + 10 * 60_000, x: 'd' },
    { s: U1, t: NOW + SESSION_GAP_MS + 11 * 60_000, x: 'e' },
    { s: U1, t: NOW + SESSION_GAP_MS + 12 * 60_000, x: 'f' },
  ];
  const evts = buildSessions(rows, { minMsgs: 3 });
  s.eq(evts.length, 2, '两场各 3 条，都合格');
});

await s.t('buildSessions：少于阈值不产事件，id 含日期', () => {
  const evts = buildSessions([{ s: U1, t: NOW }, { s: U1, t: NOW + 1000 }], { minMsgs: 3 });
  s.eq(evts.length, 0, '两条不成场');
  const ok = buildSessions([{ s: U1, t: NOW }, { s: U1, t: NOW + 1000 }, { s: U2, t: NOW + 2000 }]);
  s.eq(ok.length, 1, '三条成场');
  s.ok(ok[0].id.startsWith('evt-2026'), 'id 含日期：' + ok[0].id);
  s.eq(ok[0].participants.length, 2, '两人');
});

await s.t('buildNarrativePrompt：只给数字不给编造空间', () => {
  const { system, prompt } = buildNarrativePrompt([{ date: '2026-12-09', startAt: NOW, endAt: NOW + 600000, participants: ['a', 'b'], msgCount: 12, score: 40 }]);
  s.ok(system.includes('不编造'), 'system 有约束');
  s.ok(prompt.includes('2026-12-09'), 'prompt 有日期');
  s.ok(prompt.includes('12 条'), 'prompt 有条数');
});

await s.t('refreshGroup：补事件 + 写叙述；重复跑不重复记账', async () => {
  const e = build();
  const date = '2026-12-09';
  writeHistory(e, date, [
    { s: U1, n: '甲', t: Date.UTC(2026, 11, 9, 10, 0, 0), k: 'text', x: 'a' },
    { s: U1, n: '甲', t: Date.UTC(2026, 11, 9, 10, 1, 0), k: 'text', x: 'b' },
    { s: U2, n: '乙', t: Date.UTC(2026, 11, 9, 10, 2, 0), k: 'text', x: 'c' },
  ]);
  const deps = { ...e.deps, ctx: fakeCtx('大家聊了几句。') };
  const r1 = await refreshGroup(deps, { groupId: GID, dates: [date], now: NOW });
  s.eq(r1.ok, true, 'ok');
  s.eq(r1.added, 1, '记了一场');
  s.eq(r1.narrative, true, '写了叙述');
  s.eq(readChronicle(e.deps, GID, 1).text, '大家聊了几句。', '叙述落盘');

  const r2 = await refreshGroup(deps, { groupId: GID, dates: [date], now: NOW });
  s.eq(r2.added, 0, '重复跑没有新事件');
  s.eq(readEvents(e.deps, GID).length, 1, '账本仍是一条');
});

await s.t('refreshGroup：LLM 失败不覆盖旧叙述', async () => {
  const e = build();
  const date = '2026-12-09';
  writeHistory(e, date, [
    { s: U1, t: Date.UTC(2026, 11, 9, 10, 0, 0), k: 'text', x: 'a' },
    { s: U1, t: Date.UTC(2026, 11, 9, 10, 1, 0), k: 'text', x: 'b' },
    { s: U1, t: Date.UTC(2026, 11, 9, 10, 2, 0), k: 'text', x: 'c' },
  ]);
  // 先写一版旧叙述
  await refreshGroup({ ...e.deps, ctx: fakeCtx('旧的叙述。') }, { groupId: GID, dates: [date], now: NOW });
  // 再加一场，但这次 LLM 返回空
  writeHistory(e, '2026-12-10', [
    { s: U2, t: Date.UTC(2026, 11, 10, 11, 0, 0), k: 'text', x: 'd' },
    { s: U2, t: Date.UTC(2026, 11, 10, 11, 1, 0), k: 'text', x: 'e' },
    { s: U2, t: Date.UTC(2026, 11, 10, 11, 2, 0), k: 'text', x: 'f' },
  ]);
  const r = await refreshGroup({ ...e.deps, ctx: fakeCtx(null) }, { groupId: GID, dates: ['2026-12-10'], now: NOW });
  s.eq(r.ok, true, '事件补成功');
  s.eq(r.narrative, false, '没写叙述');
  s.eq(readChronicle(e.deps, GID, 1).text, '旧的叙述。', '旧叙述还在');
});

await s.t('generateDiary：素材够时写盘，读得回', async () => {
  const e = build();
  const date = '2026-12-09';
  writeHistory(e, date, [
    { s: U1, n: '甲', t: Date.UTC(2026, 11, 9, 10, 0, 0), k: 'text', x: '今天打球赢了' },
    { s: U2, n: '乙', t: Date.UTC(2026, 11, 9, 10, 1, 0), k: 'text', x: '下周考试' },
    { s: U1, n: '甲', t: Date.UTC(2026, 11, 9, 10, 2, 0), k: 'text', x: '加油' },
  ]);
  const deps = { ...e.deps, ctx: fakeCtx('今天群里聊了打球和考试。') };
  const r = await generateDiary(deps, { groupId: GID, date, now: NOW });
  s.eq(r.ok, true, 'ok');
  s.eq(r.samples, 3, '用了 3 条');
  s.eq(readDiary(e.deps, GID, date).text, '今天群里聊了打球和考试。', '读得回');
});

await s.t('generateDiary：素材太少不硬写', async () => {
  const e = build();
  writeHistory(e, '2026-12-09', [{ s: U1, t: Date.UTC(2026, 11, 9, 10, 0, 0), k: 'text', x: '在' }]);
  const r = await generateDiary({ ...e.deps, ctx: fakeCtx('x') }, { groupId: GID, date: '2026-12-09', now: NOW });
  s.eq(r.ok, false, '不 ok');
  s.ok(String(r.error).includes('太少'), '说明原因');
});

await s.t('任务清单含五个任务', () => {
  s.eq(TASK_IDS, ['memory_gc', 'chronicle', 'diary', 'life', 'storage_scan'], 'ids');
});

s.done();
