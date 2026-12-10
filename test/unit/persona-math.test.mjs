/**
 * persona-math.test.mjs — 人格纯算法（时间 / 关系 / 情绪轴）
 *
 * 从 bnnbotbox 的 r4/{time,mood-state,relationship}.js 原样搬来（共 1262 行，未改算法）。
 * 这里验证「搬过来之后行为没变」：边界值、衰减、冷却、迭代收敛方向。
 */

import { createSuite } from '../harness.mjs';
import {
  DEFAULT_TIME_ZONE, DAY_MS, dayKeyOf, isValidTimeZone, resolveTimeZone,
  secondsOfDay, isSleepWindow, zonedTime,
} from '../../lib/persona/time.mjs';
import {
  DEFAULT_LEVEL_BOUNDS, levelForScore, applyDecay, canScore, scoreEvent,
  dayKey, dayDiff, relationshipTag, TEMP_ATTITUDE_COLD,
} from '../../lib/persona/relationship.mjs';
import {
  NEUTRAL, normalizeAxes, isFullV6, drift, applyTimeRevert,
  applyDailyRecover, refreshDerived, detectState, buildText,
} from '../../lib/persona/mood-state.mjs';

const s = createSuite('persona-math');

// 2026-12-10 00:30 北京时间
const NOW = Date.UTC(2026, 11, 9, 16, 30, 0);

await s.t('time：时区校验与默认值', () => {
  s.eq(DEFAULT_TIME_ZONE, 'Asia/Shanghai', '默认时区');
  s.eq(isValidTimeZone('Asia/Shanghai'), true, '合法时区');
  s.eq(isValidTimeZone('Nope/Zone'), false, '非法时区');
  s.eq(resolveTimeZone(''), DEFAULT_TIME_ZONE, '空串回退默认');
  s.ok(typeof resolveTimeZone('Nope/Zone') === 'string', '非法也返回字符串');
});

await s.t('time：日期键按本地时区（UTC 仍是前一天）', () => {
  s.eq(dayKeyOf(NOW, 'Asia/Shanghai'), '2026-12-10', '北京');
  s.eq(dayKeyOf(NOW, 'UTC'), '2026-12-09', 'UTC');
});

await s.t('time：一天内秒数与睡眠窗口', () => {
  const t = zonedTime(NOW, 'Asia/Shanghai');
  s.eq(t.hour, 0, 'hour');
  s.eq(t.minute, 30, 'minute');
  s.eq(secondsOfDay(NOW, 'Asia/Shanghai'), 30 * 60, 'secondsOfDay');
  s.eq(isSleepWindow(3), true, '3 点在睡眠窗');
  s.eq(isSleepWindow(12), false, '12 点不在');
});

await s.t('relationship：等级边界', () => {
  const b = DEFAULT_LEVEL_BOUNDS;
  s.eq(levelForScore(-100, b), 'L3', '-100');
  s.eq(levelForScore(-5, b), 'L2', '-5（L2 下界）');
  s.eq(levelForScore(9.9, b), 'L2', '9.9');
  s.eq(levelForScore(10, b), 'L1', '10（L1 下界）');
  s.eq(levelForScore(25, b), 'L0', '25（L0 下界）');
  s.eq(levelForScore(100, b), 'L0', '100');
});

await s.t('relationship：日期差与日期键', () => {
  s.eq(dayDiff(NOW, NOW - DAY_MS, 'Asia/Shanghai'), 1, '减一天');
  s.eq(dayDiff(NOW, NOW, 'Asia/Shanghai'), 0, '同一天');
  s.eq(dayKey(NOW, 'Asia/Shanghai'), '2026-12-10', 'dayKey');
});

await s.t('relationship：首次衰减只打时间戳、不扣分', () => {
  const e = applyDecay({ score: 40, lastDecayAt: 0 }, NOW, { decay_per_day: 3 });
  s.eq(e.score, 40, '没扣分');
  s.eq(e.lastDecayAt, NOW, '时间戳已写');
  s.eq(e.level, 'L2', 'level 保持入参推导');
});

await s.t('relationship：跨天按衰减率扣分并降级', () => {
  const prev = { score: 40, lastDecayAt: NOW - 3 * DAY_MS };
  const e = applyDecay(prev, NOW, { decay_per_day: 5, level_bounds: DEFAULT_LEVEL_BOUNDS });
  s.eq(e.score, 25, '40 - 5*3');
  s.eq(e.level, 'L0', '刚好到 L0 下界');
  s.eq(prev.score, 40, '不改入参');
});

await s.t('relationship：冷却期内不重复计分，过了就计', () => {
  const cfg = { score_reply: 3, score_cooldown_minutes: 10, level_bounds: DEFAULT_LEVEL_BOUNDS };
  const e1 = scoreEvent({ score: 20, lastDecayAt: NOW }, 'reply', NOW, cfg);
  s.eq(e1.score, 23, '首次 +3');
  const e2 = scoreEvent(e1, 'reply', NOW + 60_000, cfg);
  s.eq(e2.score, 23, '1 分钟后不加');
  const e3 = scoreEvent(e2, 'reply', NOW + 11 * 60_000, cfg);
  s.eq(e3.score, 26, '11 分钟后 +3');
  s.eq(canScore(e3, 'reply', NOW + 12 * 60_000, cfg), false, 'canScore false');
});

await s.t('relationship：分数被钳在 [-100,100]', () => {
  const cfg = { score_reply: 1000, level_bounds: DEFAULT_LEVEL_BOUNDS };
  s.eq(scoreEvent({ score: 50, lastDecayAt: NOW }, 'reply', NOW, cfg).score, 100, '上限');
  const cfg2 = { score_reply: -1000, level_bounds: DEFAULT_LEVEL_BOUNDS };
  s.eq(scoreEvent({ score: -50, lastDecayAt: NOW }, 'reply', NOW, cfg2).score, -100, '下限');
});

await s.t('relationship：标签与临时态度字段存在', () => {
  s.eq(typeof relationshipTag('L0', {}), 'string', '标签');
  s.eq(TEMP_ATTITUDE_COLD, '冷淡', '临时态度常量');
});

await s.t('mood-state：normalizeAxes 补默认值并钳制', () => {
  const a = normalizeAxes({ valence: 2, arousal: -1 });
  s.eq(a.valence, 1, '上钳');
  s.eq(a.arousal, 0, '下钳');
  s.eq(a.calm, NEUTRAL, '缺省补中性');
  s.eq(Object.keys(a).length >= 7, true, '含 samples/updatedAt');
  s.eq(isFullV6(a), true, 'isFullV6');
});

await s.t('mood-state：drift 朝信号方向移动且不越界', () => {
  const prev = normalizeAxes({});
  const next = drift(prev, { valence: 1, arousal: 1 }, NOW, 0.25);
  s.ok(next.valence > prev.valence, 'valence 上升');
  s.ok(next.arousal > prev.arousal, 'arousal 上升');
  s.ok(next.valence <= 1 && next.arousal <= 1, '不越界');
});

await s.t('mood-state：没 updatedAt 就不做时间回正（首次见面不乱改）', () => {
  const hot = normalizeAxes({ valence: 1, arousal: 1 });
  const later = applyTimeRevert(hot, NOW + 6 * 3600_000);
  s.eq(later.valence, hot.valence, '原样返回');
});

await s.t('mood-state：时间回正朝中性走（有 updatedAt 才生效）', () => {
  const hot = normalizeAxes({ valence: 1, arousal: 1, calm: 0, updatedAt: NOW });
  const later = applyTimeRevert(hot, NOW + 6 * 3600_000);
  s.ok(later.valence < hot.valence, 'valence 回落');
  s.ok(later.arousal < hot.arousal, 'arousal 回落');
  s.ok(later.calm > hot.calm, 'calm 回升');
  s.ok(later.valence >= 0.5, '不会穿过中性点');
});

await s.t('mood-state：日恢复把 arousal/calm 拉到目标（隔天才生效）', () => {
  const low = normalizeAxes({ arousal: 0.1, calm: 0.1, updatedAt: NOW - 2 * DAY_MS });
  const r = applyDailyRecover(low, NOW);
  s.ok(r.days >= 1, 'days');
  s.ok(r.axes.arousal > low.arousal, 'arousal 被拉起');
  s.ok(r.axes.calm > low.calm, 'calm 被拉起');
  s.ok(r.recovered.includes('arousal') && r.recovered.includes('calm'), 'recovered 清单');

  const sameDay = applyDailyRecover(normalizeAxes({ arousal: 0.1, updatedAt: NOW }), NOW + 60_000);
  s.eq(sameDay.days, 0, '同一天不动');
  s.eq(sameDay.recovered, [], '同一天 recovered 空');
});

await s.t('mood-state：refreshDerived 与 detectState / buildText 可用', () => {
  const a = refreshDerived(normalizeAxes({ valence: -0.5, arousal: 0.9 }));
  const st = detectState(a, {});
  s.ok(st.state === null || typeof st.state === 'object', 'detectState 返回结构');
  s.ok(typeof st.hint === 'string', 'hint 是字符串');
  s.eq(typeof buildText(a), 'string', 'buildText');
});

s.done();
