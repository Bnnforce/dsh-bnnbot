/**
 * lottery.test.mjs — 抽奖（扣分 / 返分 / 中图 / 图库空降级）
 *
 * 守住：权重区间、积分不够拒绝、返分用 refund、图库空不崩、余额正确。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { draw, drawPrize, pickImage, PRIZES, LOTTERY_PRICE } from '../../lib/domain/lottery/index.js';

const s = createSuite('lottery');
const UID = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function build(balance = 100) {
  const ws = makeTempDir('lo-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 1, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'global', writer: 'plugin', readable: true, writable: 'self', legacy: null },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  mkdirSync(join(ud, 'content', 'points'), { recursive: true });
  writeFileSync(join(ud, 'content', 'points', UID + '.json'), JSON.stringify({
    balance, stats: { totalEarned: 0, totalSpent: 0, lastActiveAt: '' }, ledger: [],
  }), 'utf8');
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json'), imageRoot: join(ws, 'Bot', '美图库') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new' },
    },
  };
}

const balanceOf = (e) => JSON.parse(readFileSync(join(e.ud, 'content', 'points', UID + '.json'), 'utf8')).balance;

await s.t('权重表：和为 100，期望值 4.6 分', () => {
  const total = PRIZES.reduce((a, b) => a + b.weight, 0);
  s.eq(total, 100, '权重和');
  const ev = PRIZES.reduce((a, b) => a + b.weight / 100 * b.points, 0);
  s.eq(ev, 4.6, '期望值');
});

await s.t('drawPrize：区间落点正确', () => {
  s.eq(drawPrize(() => 0).key, 'none', '0 → 谢谢参与');
  s.eq(drawPrize(() => 0.5).key, 'image', '0.5 → 一张图');
  s.eq(drawPrize(() => 0.8).key, 'small', '0.8 → 返 5');
  s.eq(drawPrize(() => 0.95).key, 'medium', '0.95 → 返 25');
  s.eq(drawPrize(() => 0.999).key, 'jackpot', '0.999 → 大奖');
});

await s.t('pickImage：图库空返回 null，有图返回路径', () => {
  const e = build();
  s.eq(pickImage(e.deps, () => 0.1), null, '目录不存在');
  mkdirSync(e.deps.paths.imageRoot, { recursive: true });
  writeFileSync(join(e.deps.paths.imageRoot, 'a.jpg'), 'x');
  writeFileSync(join(e.deps.paths.imageRoot, 'b.png'), 'x');
  const p = pickImage(e.deps, () => 0.1);
  s.ok(typeof p === 'string' && /\.(jpg|png)$/.test(p), '返回图片路径');
});

await s.t('draw：积分不够 → 拒绝且不扣分', async () => {
  const e = build(10);
  const r = await draw(e.deps, { userId: UID, random: () => 0.5 });
  s.eq(r.ok, false, '不 ok');
  s.eq(r.reason, 'NO_MONEY', 'reason');
  s.eq(balanceOf(e), 10, '余额没变');
});

await s.t('draw：扣 30 分，没中奖余额正确', async () => {
  const e = build(100);
  const r = await draw(e.deps, { userId: UID, random: () => 0 });
  s.eq(r.ok, true, 'ok');
  s.eq(r.prize.key, 'none', '奖项');
  s.eq(r.spent, LOTTERY_PRICE, '花费');
  s.eq(r.refunded, 0, '没返分');
  s.eq(balanceOf(e), 70, '余额 70');
});

await s.t('draw：返 5 分 → 扣 30 退 5', async () => {
  const e = build(100);
  const r = await draw(e.deps, { userId: UID, random: () => 0.8 });
  s.eq(r.prize.key, 'small', '奖项');
  s.eq(r.refunded, 5, '返 5');
  s.eq(balanceOf(e), 75, '余额 75');
});

await s.t('draw：中图但图库空 → 降级谢谢参与，仍扣分', async () => {
  const e = build(100);
  const r = await draw(e.deps, { userId: UID, random: () => 0.5 });
  s.eq(r.prize.key, 'none', '降级');
  s.ok(String(r.text).includes('图库空的'), '说明原因');
  s.eq(balanceOf(e), 70, '余额 70');
});

await s.t('draw：中图且图库有图 → 返回路径', async () => {
  const e = build(100);
  mkdirSync(e.deps.paths.imageRoot, { recursive: true });
  writeFileSync(join(e.deps.paths.imageRoot, 'a.jpg'), 'x');
  const r = await draw(e.deps, { userId: UID, random: () => 0.5 });
  s.eq(r.prize.key, 'image', '奖项');
  s.ok(String(r.imagePath).endsWith('a.jpg'), '路径');
  s.eq(balanceOf(e), 70, '余额 70');
});

s.done();
