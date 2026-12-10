/**
 * pairing.test.mjs — 结缘（domain 层）
 *
 * 守住：排除自己/bot、按天覆盖、加权历史降权、判词与档位合法、积分每日上限。
 */

import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { drawPairing, pruneOld, todayRecord, historyOf, KEEP_DAYS } from '../../lib/domain/pairing/index.js';
import { TIERS } from '../../lib/domain/pairing/verdicts.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('pairing');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const U1 = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const U2 = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const U3 = 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
const BOT = 'EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';

const KINDS = {
  members: { label: '台账', path: 'content/members', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
  relationsPairing: { label: '结缘', path: 'content/relations/pairing', format: 'json-per-group', scope: 'group', writer: 'plugin', readable: true, writable: 'system', legacy: null },
  points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'global', writer: 'plugin', readable: true, writable: 'self', legacy: null },
};

function build() {
  const ws = makeTempDir('pr-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 3, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: KINDS, configs: {}, states: {}, logs: {}, caches: {},
  });
  // 成员台账：三个人 + bot
  writeJsonAtomic(join(ud, 'content', 'members', GID + '.json'), {
    version: 1, gid: GID,
    members: {
      [U1]: { name: '甲', messageCount: 5 },
      [U2]: { name: '乙', messageCount: 3 },
      [U3]: { name: '丙', messageCount: 1 },
      [BOT]: { name: '她', messageCount: 99 },
    },
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new', ownerIds: [U1] },
    },
  };
}

const env = build();
const stateFile = join(env.ud, 'content', 'relations', 'pairing', 'group_' + GID + '.json');
const readState = () => JSON.parse(readFileSync(stateFile, 'utf8'));

await s.t('pruneOld：超过 7 天的日期与历史都清掉', () => {
  const now = Date.now();
  const old = dayKeyOf(now - (KEEP_DAYS + 2) * 86_400_000);
  const fresh = dayKeyOf(now - 86_400_000);
  const st = {
    days: { [old]: { a: 1 }, [fresh]: { b: 2 } },
    history: { [U2]: [old], [U3]: [old, fresh] },
  };
  const removed = pruneOld(st, now);
  s.eq(removed, 1, '删了 1 天');
  s.eq(Object.keys(st.days), [fresh], '只剩新鲜那天');
  s.eq(st.history[U2], undefined, '历史全过期的键删掉');
  s.eq(st.history[U3], [fresh], '保留新鲜日期');
});

await s.t('historyOf：3 天 / 7 天命中数', () => {
  const now = Date.now();
  const st = { history: { [U2]: [dayKeyOf(now), dayKeyOf(now - 5 * 86_400_000)] } };
  const h = historyOf(st, U2, now);
  s.eq(h.hits3, 1, '3 天内 1 次');
  s.eq(h.hits7, 2, '7 天内 2 次');
  s.eq(h.everDrawn, true, '抽中过');
  s.eq(historyOf(st, U3, now).everDrawn, false, '没抽中过');
});

await s.t('抽一次：不抽自己、不抽 bot，结果合法并落盘', async () => {
  const r = await drawPairing(env.deps, {
    groupId: GID, fromUser: U1, botId: BOT,
    candidates: [
      { openid: U1, name: '甲' }, { openid: U2, name: '乙' },
      { openid: U3, name: '丙' }, { openid: BOT, name: '她' },
    ],
    now: 1_800_000_000_000, rng: () => 0.5,
  });
  s.eq(r.ok, true, 'ok');
  s.ok(r.record.target !== U1, '不是自己');
  s.ok(r.record.target !== BOT, '不是 bot');
  s.ok(TIERS.some((t) => t.id === r.record.tier), '档位合法');
  s.ok(r.record.score >= 20 && r.record.score <= 99, '缘分值范围');
  s.ok(typeof r.record.verdict === 'string' && r.record.verdict.length > 0, '有判词');
  s.eq(existsSync(stateFile), true, '落盘了');

  const st = readState();
  const day = dayKeyOf(1_800_000_000_000);
  s.ok(st.days[day][U1], '当天记录存在');
  s.eq(st.days[day][U1].target, r.record.target, '记录里的人一致');
});

await s.t('同一天再抽：覆盖当天记录，不是新增', async () => {
  const now = 1_800_000_000_000;
  await drawPairing(env.deps, {
    groupId: GID, fromUser: U1, botId: BOT,
    candidates: [{ openid: U2, name: '乙' }, { openid: U3, name: '丙' }],
    now: now + 60_000, rng: () => 0.9,
  });
  const st = readState();
  const day = dayKeyOf(now);
  s.eq(Object.keys(st.days[day]).length, 1, '一天只有一条（按人）');
  const rec = todayRecord(st, U1, now);
  s.ok(rec && rec.at >= now, '记录是后一条');
});

await s.t('空池返回 EMPTY，不写盘', async () => {
  const e2 = build();
  const r = await drawPairing(e2.deps, {
    groupId: GID, fromUser: U1, botId: BOT,
    candidates: [{ openid: U1 }, { openid: BOT }],
    now: Date.now(),
  });
  s.eq(r.ok, false, '不 ok');
  s.eq(r.reason, 'EMPTY', 'reason');
});

await s.t('积分：每天前 3 次发，第 4 次为 0', async () => {
  const e3 = build();
  const now = Date.now();
  const cands = [{ openid: U2, name: '乙' }, { openid: U3, name: '丙' }];
  let last;
  for (let i = 0; i < 4; i += 1) {
    last = await drawPairing(e3.deps, { groupId: GID, fromUser: U1, candidates: cands, now: now + i, rng: () => 0.5 });
    s.eq(last.ok, true, '第 ' + (i + 1) + ' 次 ok');
  }
  // 第 4 次记录里的 points 应为 0（上限 3）
  s.eq(last.record.points, 0, '第 4 次不给分');
});

s.done();
