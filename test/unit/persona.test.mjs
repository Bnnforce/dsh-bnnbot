/**
 * persona.test.mjs — 情感 / 关系 / 结缘（读）
 *
 * 这是「人格能力」的第一块：先把**读**做对，再谈算法搬运。
 * 数据形状由 kinds/mood.js 与 kinds/relations.js 独占定义。
 */

import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { apply } from '../../lib/index.js';
import { ALL_TOOL_NAMES } from '../../lib/tools/index.js';
import { readMoodAxes, readMoodDay, listMoodDays } from '../../lib/data/kinds/mood.js';
import { readInteractions, relationsOf, readPairing, readScores, scoreOf } from '../../lib/data/kinds/relations.js';

const s = createSuite('persona');

const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const U1 = '22222222222222222222222222222222';
const U2 = '33333333333333333333333333333333';
const U3 = '11111111111111111111111111111111';

const KINDS = {
  mood: { label: '情感', path: 'content/mood', format: 'json', scope: 'global', writer: 'plugin', readable: true, writable: 'system', legacy: null },
  relationsInteractions: { label: '互动', path: 'content/relations/interactions', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
  relationsPairing: { label: '结缘', path: 'content/relations/pairing', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  relationsScores: { label: '关系分', path: 'content/relations/scores', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
};

function build() {
  const ws = makeTempDir('persona-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 4, configs: 0, states: 1, logs: 0, caches: 0 },
    kinds: KINDS,
    configs: {},
    states: { moodAxes: { label: '情感轴', path: 'state/mood-axes.json', writer: 'plugin', legacy: null } },
    logs: {}, caches: {},
  });
  writeJsonAtomic(join(ud, 'state', 'mood-axes.json'), {
    valence: 0.5299, arousal: 0.7546, calm: 0.4492, expressiveness: 0.5504,
    playfulness: 0.5771, rapport: 1, samples: 116, updatedAt: 1796867421850,
  });
  writeJsonAtomic(join(ud, 'content', 'mood', '2026-12-01.json'), { date: '2026-12-01', mood: 0.52, energy: 0.42, samples: 1 });
  writeJsonAtomic(join(ud, 'content', 'mood', '2026-12-06.json'), { date: '2026-12-06', mood: 0.6, energy: 0.5, samples: 3 });
  writeJsonAtomic(join(ud, 'content', 'relations', 'interactions', GID + '.json'), {
    [U1 + '|' + U2]: { interactions: 5, closeness: 0.62, close: true, sync: 1, tension: 0 },
    [U3 + '|' + U1]: { interactions: 2, closeness: 0.15, close: false, sync: 0, tension: 0.3 },
    [U2 + '|' + U3]: { interactions: 1, closeness: 0.2, close: false, sync: 0, tension: 0 },
  });
  writeJsonAtomic(join(ud, 'content', 'relations', 'scores', GID + '.json'), {
    [U1]: { level: 'L2', score: 0, lastDecayAt: 0, scoreCooldowns: {}, temporaryAttitude: '', messageCount: 56 },
    [U2]: { level: 'L3', score: -18, lastDecayAt: 0, scoreCooldowns: {}, temporaryAttitude: '冷淡', temporaryAttitudeExpiresAt: Date.now() + 3600_000, messageCount: 1484 },
  });
  writeJsonAtomic(join(ud, 'content', 'relations', 'pairing', 'group_' + GID + '.json'), {
    version: 1,
    gid: GID,
    days: {
      '2026-12-07': { [U1]: { target: U2, targetName: '甲', score: 88, tier: 'soul', tierLabel: '天作之合', verdict: '很配' } },
      '2026-12-08': {
        [U1]: { target: U2, targetName: '甲', score: 40, tier: 'apart', tierLabel: '无缘', verdict: '来日方长' },
        [U3]: { target: U2, targetName: '甲', score: 77, tier: 'good', tierLabel: '不错', verdict: '还行' },
      },
    },
  });
  return { ws, ud, deps: { paths: { userData: ud, registry: join(ud, '_registry.json') }, registry: { kinds: KINDS, states: { moodAxes: { path: 'state/mood-axes.json' } } } } };
}

const env = build();

await s.t('情感轴：读到六轴与样本数', () => {
  const r = readMoodAxes(env.deps);
  s.eq(r.found, true, 'found');
  s.eq(r.axes.valence, 0.53, '四舍五入到三位');
  s.eq(Object.keys(r.axes).length, 6, '轴数');
  s.eq(r.samples, 116, 'samples');
});

await s.t('情感轴缺失时 found=false 不抛', () => {
  const r = readMoodAxes({ paths: { userData: env.ud }, registry: { kinds: KINDS, states: {} } });
  s.eq(r.found, false, 'found');
  s.ok(typeof r.note === 'string', 'note');
});

await s.t('逐日快照：列出日期、取最近、取指定、取不存在', () => {
  s.eq(listMoodDays(env.deps), ['2026-12-01', '2026-12-06'], '日期升序');
  s.eq(readMoodDay(env.deps).date, '2026-12-06', '最近一天');
  s.eq(readMoodDay(env.deps, '2026-12-01').dims.mood, 0.52, '指定日期');
  s.eq(readMoodDay(env.deps, '2020-01-01').found, false, '不存在');
});

await s.t('互动表：两个方向都能查到，按亲密度降序', () => {
  const rows = relationsOf(env.deps, GID, U1, 10);
  s.eq(rows.length, 2, '与 U1 相关 2 条');
  s.eq(rows[0].peer, U2, '最亲密是 U2');
  s.eq(rows[0].closeness, 0.62, 'closeness');
  s.eq(rows[1].peer, U3, '第二条是 U3（反向键）');
  s.eq(rows[1].tension, 0.3, 'tension');
  s.eq(Object.keys(readInteractions(env.deps, GID)).length, 3, '表条数');
});

await s.t('互动表：没记录的群返回空', () => {
  s.eq(relationsOf(env.deps, U3 + U1, U2, 5), [], '空');
});

await s.t('结缘：默认最近一天，按缘分分降序', () => {
  const r = readPairing(env.deps, GID);
  s.eq(r.found, true, 'found');
  s.eq(r.date, '2026-12-08', '最近日期');
  s.eq(r.items.map((x) => x.score), [77, 40], '降序');
  s.eq(r.items[0].tierLabel, '不错', '档位');
});

await s.t('结缘：指定日期与不存在日期', () => {
  s.eq(readPairing(env.deps, GID, '2026-12-07').items[0].score, 88, '指定');
  const miss = readPairing(env.deps, GID, '2020-01-01');
  s.eq(miss.found, false, 'found');
  s.ok(miss.note, 'note');
});

await s.t('结缘：没记录的群返回 found=false', () => {
  s.eq(readPairing(env.deps, 'AABBCCDDEEFF00112233445566778899').found, false, 'found');
});


await s.t('关系分：读到分数并按当前 score 重算等级', () => {
  s.eq(Object.keys(readScores(env.deps, GID)).length, 2, '表条数');
  const a = scoreOf(env.deps, GID, U1);
  s.eq(a.found, true, 'found');
  s.eq(a.score, 0, 'score');
  s.eq(a.level, 'L2', '0 分是 L2');
  s.has(a.tag, '当前关系标签', 'tag 文案');
  s.eq(a.messageCount, 56, '消息数');
});

await s.t('关系分：档案 level 与 score 不一致时以 score 为准', () => {
  const b = scoreOf(env.deps, GID, U2);
  s.eq(b.score, -18, 'score');
  s.eq(b.level, 'L3', '按 -18 算 L3（档案里写的也是 L3）');
  s.eq(b.tempAttitude, '冷淡', '未过期的临时态度');
});

await s.t('关系分：没记录的人返回 found=false', () => {
  const c = scoreOf(env.deps, GID, U3);
  s.eq(c.found, false, 'found');
  s.eq(c.level, '', 'level 空');
});

// ── 工具层 ──
const got = [];
await apply(
  { tools: { register(t) { got.push(t); } }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
  { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [U2] },
);
const byName = (n) => got.find((t) => t.name === n);

await s.t('工具总数为 ALL_TOOL_NAMES，三个新读工具都在', () => {
  s.eq(got.length, ALL_TOOL_NAMES.length, '注册数');
  for (const n of ['read_mood', 'read_relation', 'read_pairing']) s.ok(byName(n), n);
});

await s.t('read_mood 输出六轴 + 最近快照 + 状态字段', async () => {
  const r = await byName('read_mood').execute({}, {});
  s.eq(Object.keys(r.axes).length, 6, '六轴');
  s.eq(r.axes.rapport, 1, 'rapport');
  s.eq(r.dayDate, '2026-12-06', 'dayDate');
  s.eq(r.dayDims.mood, 0.6, 'dayDims.mood');
  for (const k of ['state', 'stateLabel', 'hint', 'text']) s.eq(typeof r[k], 'string', k + ' 是字符串');
});

await s.t('read_mood 能推断出状态并给出提示语', async () => {
  const orig = { valence: 0.5299, arousal: 0.7546, calm: 0.4492, expressiveness: 0.5504, playfulness: 0.5771, rapport: 1, samples: 116 };
  writeJsonAtomic(join(env.ud, 'state', 'mood-axes.json'), { ...orig, valence: 0.2, arousal: 0.3, calm: 0.2, samples: 20 });
  const low = await byName('read_mood').execute({}, {});
  s.eq(low.state, 'low', '低落状态');
  s.eq(low.stateLabel, '低落', '中文名');
  s.ok(low.hint.length > 0, 'hint 非空');
  s.has(low.text, '底色', 'text 是注入用底色');
  writeJsonAtomic(join(env.ud, 'state', 'mood-axes.json'), orig);
  const back = await byName('read_mood').execute({}, {});
  s.eq(back.state, '', '恢复后无匹配状态');
});

await s.t('read_relation 输出关系行 + 关系分/等级', async () => {
  const r = await byName('read_relation').execute({ group_id: GID, user_id: U1 }, {});
  s.eq(r.tableSize, 3, 'tableSize');
  s.eq(r.items.length, 2, 'items');
  s.eq(r.items[0].peer, U2, 'peer');
  s.eq(r.score, 0, 'score');
  s.eq(r.level, 'L2', 'level');
  s.eq(r.messageCount, 56, 'messageCount');
});

await s.t('read_relation 带出未过期的临时态度', async () => {
  const r = await byName('read_relation').execute({ group_id: GID, user_id: U2 }, {});
  s.eq(r.tempAttitude, '冷淡', 'tempAttitude');
  s.eq(r.score, -18, 'score');
});

await s.t('read_relation 非法 id 抛错', async () => {
  await s.throws(() => byName('read_relation').execute({ group_id: GID, user_id: '../x' }, {}), 'user_id', '非法');
});

await s.t('read_pairing 输出结构化结果', async () => {
  const r = await byName('read_pairing').execute({ group_id: GID }, {});
  s.eq(r.found, true, 'found');
  s.eq(r.items.length, 2, 'items');
  s.eq(r.items[0].toName, '甲', 'toName');
});

s.done();
