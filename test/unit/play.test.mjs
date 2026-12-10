/**
 * play.test.mjs — 玩法：签到 / 排行榜 / 权限
 *
 * 玩法算法是从旧扩展包原样搬来的（earn.mjs / spend.mjs），这里只验证
 * 「接进新路径层之后行为没变」：签到一次、重复签到、余额入账、排行榜排序、权限。
 */

import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic, writeTextAtomic } from '../../lib/data/io/write.js';
import { apply } from '../../lib/index.js';
import { ALL_TOOL_NAMES } from '../../lib/tools/index.js';

const s = createSuite('play');

const UID = '22222222222222222222222222222222';
const UID2 = '33333333333333333333333333333333';
const UID3 = '11111111111111111111111111111111';

const KINDS = {
  points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'self', legacy: null },
};

function build() {
  const ws = makeTempDir('play-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 1, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: KINDS, configs: {}, states: {}, logs: {}, caches: {},
  });
  // 三个人：30 / 10 / 10（后者平手按 openid 排）
  writeJsonAtomic(join(ud, 'content', 'points', UID + '.json'), { version: 1, openid: UID, name: '甲', balance: 30 });
  writeJsonAtomic(join(ud, 'content', 'points', UID2 + '.json'), { version: 1, openid: UID2, name: '乙', balance: 10 });
  writeJsonAtomic(join(ud, 'content', 'points', UID3 + '.json'), { version: 1, openid: UID3, name: '丙', balance: 10 });
  return { ws, ud };
}

const env = build();
const got = [];
await apply(
  { tools: { register(t) { got.push(t); } }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
  { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [UID2] },
);
const byName = (n) => got.find((t) => t.name === n);

await s.t('工具总数 14 且玩法工具都在', () => {
  s.eq(got.length, ALL_TOOL_NAMES.length, '注册数');
  s.ok(byName('play_checkin'), 'play_checkin');
  s.ok(byName('read_leaderboard'), 'read_leaderboard');
});

await s.t('排行榜按余额降序，平手按 openid', async () => {
  const r = await byName('read_leaderboard').execute({ limit: 10 }, {});
  s.eq(r.total, 3, 'total');
  // 期望顺序按规则现算，不写死名字 —— 假 id 一换顺序就变（踩过）
  const seed = [['甲', UID, 30], ['乙', UID2, 10], ['丙', UID3, 10]];
  const expect = seed.slice().sort((a, b) => (b[2] - a[2]) || a[1].localeCompare(b[1])).map((x) => x[0]);
  s.eq(r.items.map((x) => x.name), expect, '顺序');
  s.eq(r.items[0].rank, 1, 'rank');
  s.eq(r.items[0].balance, 30, 'balance');
});

await s.t('排行榜 limit 生效', async () => {
  const r = await byName('read_leaderboard').execute({ limit: 1 }, {});
  s.eq(r.items.length, 1, 'items');
});

await s.t('签到一次成功并加余额', async () => {
  const before = await byName('read_points').execute({ user_id: UID2 }, {});
  const r = await byName('play_checkin').execute({ user_id: UID2, requested_by: UID2 }, {});
  s.eq(r.ok, true, 'ok');
  s.ok(r.points > 0, 'points > 0');
  s.eq(r.balance, (before.balance || 0) + r.points, '余额 = 原 + 本次');
  s.eq(r.totalDays, 1, 'totalDays');
});

await s.t('同一天重复签到返回 ALREADY，不加分', async () => {
  const first = await byName('read_points').execute({ user_id: UID2 }, {});
  const r = await byName('play_checkin').execute({ user_id: UID2, requested_by: UID2 }, {});
  s.eq(r.ok, false, 'ok');
  s.eq(r.reason, 'ALREADY', 'reason');
  const after = await byName('read_points').execute({ user_id: UID2 }, {});
  s.eq(after.balance, first.balance, '余额没变');
});

await s.t('签到写在新路径（不碰旧路径）', async () => {
  const { readdirSync } = await import('node:fs');
  const fresh = readdirSync(join(env.ud, 'content', 'points')).filter((f) => f.endsWith('.json'));
  s.ok(fresh.length >= 3, '新路径有档案');
  const data = JSON.parse(await import('node:fs').then((m) => m.readFileSync(join(env.ud, 'content', 'points', UID2 + '.json'), 'utf8')));
  s.ok(data.ledger.length >= 1, 'ledger 有记录');
  s.eq(data.checkin.totalDays, 1, '签到天数落库');
});

await s.t('替别人签到被拒（writable=self）', async () => {
  const r = await byName('play_checkin').execute({ user_id: UID, requested_by: UID2 }, {});
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '只能写自己的', 'error');
});

await s.t('非法 user_id 抛错', async () => {
  await s.throws(() => byName('play_checkin').execute({ user_id: '../x', requested_by: UID }, {}), 'user_id', '非法 id');
});

await s.t('没有积分档案的人签到会自动建档', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778899';
  const r = await byName('play_checkin').execute({ user_id: fresh, requested_by: fresh, name: '新人' }, {});
  s.eq(r.ok, true, 'ok');
  s.eq(r.totalDays, 1, 'days');
  const d = await byName('read_points').execute({ user_id: fresh }, {});
  s.eq(d.found, true, '建档');
  s.eq(d.name, '新人', '昵称');
});


await s.t('抽签一次成功，结果由日期+openid 固定', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778899';
  const r1 = await byName('play_fortune').execute({ user_id: fresh, requested_by: fresh }, {});
  s.eq(r1.ok, true, 'ok');
  s.ok(r1.score >= 1 && r1.score <= 10, 'score 范围');
  s.ok(typeof r1.tier === 'string' && r1.tier.length > 0, 'tier');
  s.ok(typeof r1.line === 'string', 'line');
  s.ok(r1.points >= 0, 'points');
  // 同一天再抽 → ALREADY
  const r2 = await byName('play_fortune').execute({ user_id: fresh, requested_by: fresh }, {});
  s.eq(r2.ok, false, '第二次');
  s.eq(r2.reason, 'ALREADY', 'reason');
});

await s.t('抽签：同一天同一人结果确定（种子固定）', async () => {
  const g = await import('../../lib/play/games.mjs');
  const a = g.drawFortune({ seed: '2026-12-10|ABC' });
  const b = g.drawFortune({ seed: '2026-12-10|ABC' });
  s.eq(a.score, b.score, 'score 相同');
  s.eq(a.line, b.line, 'line 相同');
  const c = g.drawFortune({ seed: '2026-12-11|ABC' });
  s.ok(typeof c.score === 'number', '换天可抽');
});

await s.t('猜拳：出拳合法、结果与积分规则一致', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778801';
  const r = await byName('play_rps').execute({ user_id: fresh, hand: '石头', requested_by: fresh }, {});
  s.eq(r.ok, true, 'ok');
  s.eq(r.myHand, '石头', 'myHand');
  s.ok(['石头', '剪刀', '布'].includes(r.botHand), 'botHand');
  s.ok(['win', 'tie', 'lose'].includes(r.result), 'result');
  const delta = r.result === 'win' ? 2 : r.result === 'tie' ? 0 : -1;
  s.eq(r.balance, Math.max(0, delta), '余额 = max(0, delta)（首局不会负）');
  s.eq(r.points, r.balance, '实发积分与余额一致');
});

await s.t('猜拳：非法出拳在参数层被拦（schema enum）', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778802';
  await s.throws(
    () => byName('play_rps').execute({ user_id: fresh, hand: '锤子', requested_by: fresh }, {}),
    'must be one of',
    '非法出拳',
  );
});

await s.t('骰子：默认 1d6，表达式可用', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778803';
  const r = await byName('play_dice').execute({ user_id: fresh, requested_by: fresh }, {});
  s.eq(r.ok, true, 'ok');
  s.eq(r.rolls.length, 1, '1 颗');
  s.ok(r.total >= 1 && r.total <= 6, 'total 范围');
  s.eq(r.points, 1, '骰子默认 +1');
  const r2 = await byName('play_dice').execute({ user_id: fresh, requested_by: fresh, expr: '2d6' }, {});
  s.eq(r2.rolls.length, 2, '2 颗');
});

await s.t('骰子：坏表达式被拒', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778804';
  const r = await byName('play_dice').execute({ user_id: fresh, requested_by: fresh, expr: 'abc' }, {});
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '表达式', 'error');
});

await s.t('每日上限：同一玩法第 6 次不再给分', async () => {
  const fresh = 'AABBCCDDEEFF00112233445566778805';
  let last = null;
  for (let i = 0; i < 6; i += 1) {
    last = await byName('play_dice').execute({ user_id: fresh, requested_by: fresh, expr: '1d6' }, {});
  }
  s.eq(last.ok, false, '第 6 次 ok=false');
  s.eq(last.reason, 'GAME_CAP', 'reason');
});

await s.t('玩法工具都受 writable=self 约束（替别人玩被拒）', async () => {
  for (const name of ['play_fortune', 'play_rps', 'play_dice']) {
    const args = { user_id: UID, requested_by: UID2 };
    if (name === 'play_rps') args.hand = '石头';
    const r = await byName(name).execute(args, {});
    s.eq(r.ok, false, name + ' 应被拒');
    s.has(r.error, '只能写自己的', name + ' error');
  }
});

s.done();
