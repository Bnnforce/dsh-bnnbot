/**
 * mood-state — 六维情感状态核心（2026-12-10 v6 重构）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 为什么重构（v5 八维的问题，实测数据支撑）
 *
 *   旧八维 = 情绪 4 + 关系 3 + 派生 1，**混了三种时间尺度和三种数据源**。
 *   实测 4055 次注入：
 *     · patience   只有 3 个取值（lastDelta 只有 0/0.05/0.09），74% 恒中性
 *     · confidence 只有 7 个取值（level 是整数 0~6），42 人无 level
 *     · focus      纯派生，落盘永远 0.5
 *     · closeness  注入点拿不到 openid → 全取「最近互动者」→ 全员 1.0
 *
 *   更根本的问题：**只覆盖了人格卡情感的一半**。
 *   卡片 4.1 要的「平静/认真/撒娇/调皮」，八维一个都表达不出来 ——
 *   全是「感受」类，没有「表达」类。
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 六维三层（方案 C）
 *
 *   ┌─ 情感层（内部状态，分钟~小时）──────────────────────────┐
 *   │  valence        效价    0.5=中立，>0.5 正面，<0.5 负面   │
 *   │  arousal        唤醒    高=有精神/激动  低=疲惫/安静      │
 *   │  calm           平静    高=从容/松      低=紧绷/不安      │
 *   └──────────────────────────────────────────────────────────┘
 *   ┌─ 表达层（对外呈现，决定"怎么说话"）────────────────────┐
 *   │  expressiveness 表达欲  高=主动起话题  低=收敛/少话      │
 *   │  playfulness    玩闹度  高=调侃/拆台/敢开玩笑 低=正经    │
 *   └──────────────────────────────────────────────────────────┘
 *   ┌─ 关系层（上下文，不是状态，天~月）──────────────────────┐
 *   │  rapport        熟络度  读官方 affinity.strength         │
 *   └──────────────────────────────────────────────────────────┘
 *
 * ⚠️ 三层的时间尺度不同，**恢复速率也必须不同**：
 *     情感层：日级恢复 + 时间回归
 *     表达层：随情感层派生（不独立恢复）
 *     关系层：只读官方，本模块不推进
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 三条铁律（沿用 v5，别改）
 *   ① **无数字**：注入文本只有行为描述，没有分数
 *   ② **是底色不是指令**：明说「语境优先」
 *   ③ **不主动解释**：明说「别解释自己怎么了」
 *
 * ⚠️ 注入预算 60 字硬上限（从 90 降下来 —— 一句话够了，不需要罗列）
 * ═══════════════════════════════════════════════════════════════════════════
 */

/* ─────────────────────────── 常量 ─────────────────────────── */

/** 六个维度的 key（顺序即注入优先级）。 */
export const DIMENSIONS = [
  'valence', 'arousal', 'calm',          // 情感层
  'expressiveness', 'playfulness',        // 表达层
  'rapport',                              // 关系层
];

/** 情感层（有独立漂移与恢复）。 */
export const EMOTION_DIMENSIONS = ['valence', 'arousal', 'calm'];

/** 表达层（由情感层 + 关系层派生，不独立恢复）。 */
export const EXPRESSION_DIMENSIONS = ['expressiveness', 'playfulness'];

/** 关系层（只读官方数据，本模块不推进）。 */
export const RELATION_DIMENSIONS = ['rapport'];

/** 中性值（0~1 中点）。 */
export const NEUTRAL = 0.5;

/** EMA 平滑系数。0.25 = 约 6-7 轮才明显变化。 */
export const ALPHA = 0.25;

/** 少于这么多样本 → 不注入（冷启动期避免瞎猜）。 */
export const MIN_SAMPLES = 3;

/** 无信号时朝中性回归的速率（每次 drift）。 */
export const REVERT_RATE = 0.02;

/** 时间驱动的回归速率（每小时）。半衰期约 8.6 小时。 */
export const TIME_REVERT_PER_HOUR = 0.08;

/** 单次时间回归的上限（防离线一周一次跳满）。 */
export const TIME_REVERT_MAX_HOURS = 12;

/** 靠「每天休息」恢复的维度。 */
export const DAILY_RECOVER_DIMENSIONS = Object.freeze(['arousal', 'calm']);

/** 休息一夜后回到的值。 */
export const DAILY_RECOVER_TARGET = 0.75;

/** 跨多天时恢复的下限（连着几天没睡好）。 */
export const DAILY_RECOVER_FLOOR = 0.55;

/** 偏离中值超过这个值才参与注入。 */
export const DEVIATION_THRESHOLD = 0.10;

/** 注入文本预算（从 90 降到 60）。 */
export const TEXT_BUDGET = 60;

/** 空状态（六维齐全）。 */
export const EMPTY_AXES = Object.freeze({
  valence: NEUTRAL,
  arousal: NEUTRAL,
  calm: NEUTRAL,
  expressiveness: NEUTRAL,
  playfulness: NEUTRAL,
  rapport: NEUTRAL,
  samples: 0,
  updatedAt: 0,
});

/* ─────────────────────────── 工具 ─────────────────────────── */

/** 钳制到 0~1；非法值 → 中性。 */
function clamp01(v) {
  if (v === null || v === undefined || v === '') return NEUTRAL;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : NEUTRAL;
}

/** 本地日期键（YYYY-MM-DD，本地时区）。 */
function localDayKey(ms) {
  const d = new Date(Number(ms) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return String(d.getFullYear()) + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/* ─────────────────────────── 归一化 ─────────────────────────── */

/**
 * 归一化任意输入 → 合法的六维状态。
 *
 * @param {unknown} raw
 */
export function normalizeAxes(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    valence: clamp01(o.valence),
    arousal: clamp01(o.arousal),
    calm: clamp01(o.calm),
    expressiveness: clamp01(o.expressiveness),
    playfulness: clamp01(o.playfulness),
    rapport: clamp01(o.rapport),
    samples: Number.isFinite(Number(o.samples)) ? Math.max(0, Math.floor(Number(o.samples))) : 0,
    updatedAt: Number.isFinite(Number(o.updatedAt)) ? Number(o.updatedAt) : 0,
  };
}

/**
 * 判断是否为「完整的六维状态」。
 * @param {unknown} raw
 */
export function isFullV6(raw) {
  if (!raw || typeof raw !== 'object') return false;
  return DIMENSIONS.every((k) => Number.isFinite(Number(raw[k])));
}

/* ─────────────────────────── 信号抽取 ─────────────────────────── */

/**
 * 从文本抽**情感层**信号。纯函数。
 *
 * ⚠️ 词表命中率实测只有 8.2%（208 条真实群消息命中 17 条）——
 *    所以它只是**第一路**，真正主力是 extractDialogueSignals 和上游 replyEmo。
 *
 * @param {string} text
 */
export function extractSignals(text) {
  const t = String(text ?? '');
  if (!t) return {};
  const s = {};

  // valence 效价：正负情绪词
  if (/心情很好|心情好|开心|高兴|愉快|满足|舒服|喜欢|真好|好运|好日子|不错|挺好|顺利|有趣|笑|谢谢|太好了/u.test(t)) s.valence = +0.3;
  else if (/难过|失落|伤心|闷|烦|孤单|空落|低落|提不起|没意思|无聊/u.test(t)) s.valence = -0.3;

  // arousal 唤醒：体力/精神
  if (/精神|元气|有劲|力气|清醒|神清气爽|状态好|效率高|兴奋/u.test(t)) s.arousal = +0.3;
  else if (/困|累|没睡|疲惫|软绵绵|打哈欠|睁不开|跑了一天|撑不住/u.test(t)) s.arousal = -0.3;

  // calm 平静：从容/紧张
  if (/从容|放松|平静|不着急|慢慢来|没关系|不用担心|安心|踏实/u.test(t)) s.calm = +0.3;
  else if (/紧张|担心|不安|慌|害怕|悬着|七上八下|不踏实|纠结/u.test(t)) s.calm = -0.3;

  // expressiveness 表达欲：社交意愿
  if (/想说话|陪我|聊聊|说说|谁陪|说说话|想跟你|想聊|你在吗/u.test(t)) s.expressiveness = +0.3;
  else if (/不想说|安静|一个人|独自|谁也不理|别烦|不聊/u.test(t)) s.expressiveness = -0.3;

  // playfulness 玩闹：调侃信号
  if (/哈哈|嘿嘿|笑死|逗你|开玩笑|才不是|哼|略|~$/u.test(t)) s.playfulness = +0.2;
  else if (/抱歉|不好意思|严肃|认真的|说正经的|抱歉/u.test(t)) s.playfulness = -0.2;

  return s;
}

/**
 * 从对话特征抽情感层信号。纯函数。
 *
 * 实测依据：483 条她的真实回复，**几乎不说情绪词**。
 * 但长度/问句/省略号/间隔都能反映状态。
 *
 * @param {string} text 她的回复文本
 * @param {{latencyMs?:number}} [meta]
 */
export function extractDialogueSignals(text, meta) {
  const t = String(text ?? '');
  if (!t || t.length < 2) return {};
  const s = {};
  const len = [...t].length;

  // ① 长度（最强信号）
  if (len > 60) {
    s.expressiveness = 0.2;
    s.arousal = 0.15;
    s.playfulness = 0.1;
  } else if (len < 15) {
    s.expressiveness = -0.25;
    s.arousal = -0.15;
    s.playfulness = -0.1;
  } else if (len < 25) {
    s.expressiveness = -0.1;
  }

  // ② 问句（她问问题 = 想互动）
  const qCount = (t.match(/[?？]/gu) || []).length;
  if (qCount > 0) {
    s.expressiveness = (s.expressiveness || 0) + Math.min(0.3, 0.25 + qCount * 0.05);
    s.playfulness = (s.playfulness || 0) + 0.05;
  }

  // ③ 省略号开头（犹豫 → 紧绷）
  if (/^[…\.]{2,}/u.test(t) || /^\.\.\./u.test(t)) {
    s.calm = -0.12;
  }

  // ④ 短句连缀（逗号密度高 = 随意/放松）
  //    ★ 2026-12-10 对称化：原来是「≥3 逗号」很难命中，
  //      而紧张信号（省略号开头）很容易命中 ⇒ composure 长期偏低（实测均值 0.204）。
  //      现在放宽到「≥2 逗号 或 句号结尾」，让放松信号也能被看见。
  const commaCount = (t.match(/[，,、]/gu) || []).length;
  if ((commaCount >= 2 && len < 60) || /[。！～~]$/u.test(t)) {
    s.calm = (s.calm || 0) + 0.1;
  }

  // ⑤ 回复间隔
  const lat = Number(meta?.latencyMs);
  if (Number.isFinite(lat) && lat > 0) {
    if (lat > 5 * 60_000) {
      s.arousal = (s.arousal || 0) - 0.2;
      s.expressiveness = (s.expressiveness || 0) - 0.15;
    } else if (lat < 30_000) {
      s.expressiveness = (s.expressiveness || 0) + 0.15;
    }
  }

  return s;
}

/**
 * 合并两路信号（同一维度相加后钳制）。纯函数。
 * @param {object} a
 * @param {object} b
 */
export function mergeSignals(a, b) {
  const out = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== 'object') continue;
    for (const [k, v] of Object.entries(src)) {
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      out[k] = (out[k] || 0) + n;
    }
  }
  for (const k of Object.keys(out)) out[k] = Math.max(-0.5, Math.min(0.5, out[k]));
  return out;
}

/**
 * 应用生活层基线（时段/素材/外部状态合并后的偏移）。纯函数。
 *
 * 与 drift 的区别：drift 是"对话信号 → 状态"，本函数是"生活事件 → 状态"。
 * 两者都做 EMA，但基线**只往上/下推一点**，不覆盖已有状态。
 *
 * @param {object} prev
 * @param {object} baseline 各维偏移量（如 { arousal: +0.15 }）
 * @param {number} now
 */
export function applyBaseline(prev, baseline, now) {
  const base = normalizeAxes(prev);
  const b = baseline && typeof baseline === 'object' ? baseline : {};
  const next = { ...base, updatedAt: Number(now) || Date.now() };

  for (const k of EMOTION_DIMENSIONS) {
    const delta = Number(b[k]);
    if (!Number.isFinite(delta) || delta === 0) continue;
    // 基线偏移按 ALPHA×0.5 应用（比对话信号轻，避免生活事件压过真实情绪）
    next[k] = clamp01(base[k] + delta * ALPHA * 0.5);
  }
  return next;
}

/* ─────────────────────────── 漂移与恢复 ─────────────────────────── */

/**
 * EMA 漂移（有信号推进，无信号纯回归）。纯函数。
 *
 * ⚠️ 只推进**情感层**。表达层由 refreshDerived 从情感层派生，
 *    不参与独立漂移 —— 否则会出现「表达欲高但心情低」这种不自然组合。
 */
export function drift(prev, signals, now, alpha) {
  const base = normalizeAxes(prev);
  const a = Number.isFinite(Number(alpha)) && Number(alpha) > 0 ? Number(alpha) : ALPHA;
  const sig = signals && typeof signals === 'object' ? signals : {};

  const next = { ...base, samples: base.samples + 1, updatedAt: Number(now) || Date.now() };

  for (const k of EMOTION_DIMENSIONS) {
    const delta = Number(sig[k]);
    if (Number.isFinite(delta)) {
      const target = clamp01(base[k] + delta);
      next[k] = clamp01(base[k] + a * (target - base[k]) + REVERT_RATE * (NEUTRAL - base[k]));
    } else {
      next[k] = clamp01(base[k] + REVERT_RATE * (NEUTRAL - base[k]));
    }
  }

  // 表达层不漂移，保持上一轮值（refreshDerived 会重算）
  return next;
}

/**
 * 时间驱动回归（按经过小时数，与调用次数无关）。纯函数。
 */
export function applyTimeRevert(axes, now) {
  const base = normalizeAxes(axes);
  const nowMs = Number(now) || Date.now();
  const lastMs = Number(base.updatedAt) || 0;
  if (!lastMs) return base;

  const hours = Math.min(TIME_REVERT_MAX_HOURS, Math.max(0, (nowMs - lastMs) / 3600000));
  if (hours <= 0) return base;

  // 指数回归：每小时朝中性靠 TIME_REVERT_PER_HOUR
  const factor = 1 - Math.pow(1 - TIME_REVERT_PER_HOUR, hours);
  const next = { ...base, updatedAt: nowMs };
  for (const k of EMOTION_DIMENSIONS) {
    next[k] = clamp01(base[k] + (NEUTRAL - base[k]) * factor);
  }
  return next;
}

/**
 * 日级恢复（体力类维度拉回基准）。纯函数。
 */
export function applyDailyRecover(axes, now) {
  const base = normalizeAxes(axes);
  const nowMs = Number(now) || Date.now();
  const lastMs = Number(base.updatedAt) || 0;
  if (!lastMs) return { axes: base, recovered: [], days: 0 };

  const lastDay = localDayKey(lastMs);
  const nowDay = localDayKey(nowMs);
  if (lastDay === nowDay) return { axes: base, recovered: [], days: 0 };

  const dayDiff = Math.max(1, Math.round((nowMs - lastMs) / 86400000));
  const target = dayDiff >= 2 ? DAILY_RECOVER_FLOOR : DAILY_RECOVER_TARGET;

  const next = { ...base, updatedAt: nowMs };
  const recovered = [];
  for (const k of DAILY_RECOVER_DIMENSIONS) {
    if (base[k] < target) {
      next[k] = clamp01(target);
      recovered.push(k);
    }
  }
  return { axes: next, recovered, days: dayDiff };
}

/**
 * 应用关系层（只写 rapport）。纯函数。
 */
export function applyRelation(prev, rel, now) {
  const base = normalizeAxes(prev);
  const r = rel && typeof rel === 'object' ? rel : {};
  const next = { ...base, updatedAt: Number(now) || Date.now() };
  for (const k of RELATION_DIMENSIONS) {
    const v = Number(r[k]);
    if (!Number.isFinite(v)) continue;
    next[k] = clamp01(v);
  }
  return next;
}

/**
 * 从情感层派生表达层。纯函数。
 *
 * 设计依据（人格卡）：
 *   · 表达欲 = 效价×0.5 + 唤醒×0.3 + 平静×0.2
 *     心情好、有精神、放松 → 更愿意主动开口
 *   · 玩闹度 = 效价×0.45 + 平静×0.25 + 唤醒×0.30
 *     心情好、不紧绷、有精神 → 敢开玩笑
 *
 * ⚠️ 两者都**围绕中性值做加权偏移**，不是直接加权平均 ——
 *   否则全中性时会算出 0.5（正确）但全高时会超过 1（钳制后失真）。
 */
export function refreshDerived(axes) {
  const base = normalizeAxes(axes);

  const v = base.valence - NEUTRAL;
  const ar = base.arousal - NEUTRAL;
  const ca = base.calm - NEUTRAL;

  base.expressiveness = clamp01(NEUTRAL + v * 0.5 + ar * 0.3 + ca * 0.2);
  base.playfulness = clamp01(NEUTRAL + v * 0.45 + ca * 0.25 + ar * 0.30);

  return base;
}

/* ─────────────────────────── 状态识别（核心） ─────────────────────────── */

/**
 * 状态组合定义。
 *
 * 每条 = 一个「她此刻是什么样」的完整判定 + 对应的**行为倾向**。
 * 行为描述**逐句来自人格卡**，不自造形容词。
 *
 * 优先级：数组顺序即优先级（越靠前越先匹配）。
 */
export const STATES = Object.freeze([
  {
    id: 'low',
    label: '低落',
    test: (a) => a.valence < 0.32 && a.arousal < 0.45,
    card: '4.1 被冷落',
    // 对谁都不解释，安静但不冷脸
    hint: '安静一点。不主动起话题，被点到会应。别解释自己怎么了。',
  },
  {
    id: 'tired',
    label: '累',
    test: (a) => a.arousal < 0.30,
    card: '2.4 她的累',
    // 关键：卡片规定「累只能被看见，不能被听见」+ 看对象
    hint: (a, ctx) => (ctx.rapport >= 0.6
      ? '有点累。可以露一点，但别直接说"我好累"。'
      : '有点累。但在这个人面前不认，撑着。'),
  },
  {
    id: 'tense',
    label: '紧绷',
    test: (a) => a.calm < 0.30,
    card: '4.1 不爽',
    hint: '有点紧。起句容易是"嗯……"，句子偏短，玩笑先收起来。',
  },
  {
    id: 'bright',
    label: '轻快',
    test: (a) => a.valence > 0.68 && a.arousal > 0.62,
    card: '4.1 开心',
    hint: '状态很好。可以主动逗、敢自夸，反问会多一点。',
  },
  {
    id: 'playful',
    label: '想闹',
    test: (a) => a.playfulness > 0.66 && a.valence > 0.55,
    card: '3.x 调皮',
    hint: '想闹一点。可以拆台、接梗，语气松。',
  },
  {
    id: 'wanting',
    label: '想说话',
    test: (a) => a.expressiveness > 0.68,
    card: '4.1 平静',
    hint: '想说话。可以主动起话题，邀请感强一点。',
  },
  {
    id: 'serious',
    label: '郑重',
    // 平静高 + 玩闹低 = 认真
    test: (a) => a.calm > 0.70 && a.playfulness < 0.35,
    card: '4.1 认真/沉重',
    hint: '这轮收起玩笑。语气放轻，一句是一句，不堆排比。',
  },
  {
    id: 'quiet',
    label: '想静',
    test: (a) => a.expressiveness < 0.32,
    card: '4.1 被冷落',
    hint: '不太想主动开口。被点到会应，但别多说。',
  },
]);

/**
 * 识别当前状态（最多 1 个）。纯函数。
 *
 * @param {object} axes
 * @param {{rapport?:number}} [ctx]
 * @returns {{state:object|null, hint:string}}
 */
export function detectState(axes, ctx = {}) {
  // ★ 2026-12-10 修：**表达层不覆盖入参**。
  //   原实现无条件 refreshDerived，会把传入的 expressiveness/playfulness 覆盖掉
  //   ⇒ wanting / playful / serious / quiet 四个状态永远不触发（实测 4/8 失效）。
  //   现在：入参若显式带了表达层值（有限数），保留之；否则才派生。
  const raw = axes && typeof axes === 'object' ? axes : {};
  const base = normalizeAxes(raw);
  const derived = refreshDerived(base);
  const a = { ...derived };
  for (const k of EXPRESSION_DIMENSIONS) {
    const v = Number(raw[k]);
    if (Number.isFinite(v)) a[k] = clamp01(v);
  }

  // 冷启动 → 不判定
  if (a.samples < MIN_SAMPLES) return { state: null, hint: '' };

  // 关系上下文：优先用传入的，否则用 rapport 维度
  const rapport = Number.isFinite(Number(ctx.rapport)) ? clamp01(ctx.rapport) : a.rapport;
  const enriched = { ...a, rapport };

  for (const st of STATES) {
    let hit = false;
    try { hit = st.test(enriched) === true; } catch { hit = false; }
    if (!hit) continue;
    const hint = typeof st.hint === 'function' ? st.hint(enriched, { rapport }) : st.hint;
    return { state: st, hint: String(hint ?? '') };
  }
  return { state: null, hint: '' };
}

/* ─────────────────────────── 边界事件（不是维度） ─────────────────────────── */

/**
 * 边界触发标记。
 *
 * ⚠️ 为什么不放进六维：人格卡 7.1 的「这个不接哦」是**对具体输入的即时反应**，
 *    不是持续状态。放进维度会被 EMA 平滑掉，反而失去"当轮就要打住"的确定性。
 *
 * 用法：检测到越界 → markBoundary() → 注入一次 → clearBoundary()
 */
let boundaryFlag = false;

/** 标记本轮触发了边界（只对当前这一轮有效）。 */
export function markBoundary() { boundaryFlag = true; }

/** 读取并清除边界标记。 */
export function takeBoundary() {
  const v = boundaryFlag;
  boundaryFlag = false;
  return v;
}

/** 边界注入文本（来自人格卡 7.1）。 */
export const BOUNDARY_HINT = '这轮不接。一句话轻轻打住，不解释、不反讽、不追问。';

/* ─────────────────────────── 注入 ─────────────────────────── */

/**
 * 生成注入文本。保证 ≤ TEXT_BUDGET 字。
 *
 * 与 v5 的区别：
 *   · 只输出 **1 条行为倾向**（不是 3 条形容词并列）
 *   · 措辞来自人格卡，不是"有点累/有点紧张"这种状态报告
 *   · 按关系档位调整强度（卡片 2.4）
 *
 * @param {object} axes
 * @param {{rapport?:number, boundary?:boolean}} [opts]
 * @returns {string} 空字符串 = 不注入
 */
export function buildText(axes, opts = {}) {
  const a = refreshDerived(axes);
  if (a.samples < MIN_SAMPLES) return '';

  // 边界优先（当轮立即生效，不看维度）
  if (opts.boundary === true) {
    const t = '[' + BOUNDARY_HINT + ']';
    return [...t].length <= TEXT_BUDGET ? t : '';
  }

  const { state, hint } = detectState(a, opts);
  if (!state || !hint) return '';

  const text = '[' + hint + '底色，语境优先，别解释自己。]';
  // 硬断言：超预算返回空（宁可没注入，也不让整段被丢弃）
  return [...text].length <= TEXT_BUDGET ? text : '[' + hint + ']';
}

/** 调试用：转成可读字符串。 */
export function describeAxes(axes) {
  const st = refreshDerived(axes);
  const parts = DIMENSIONS.map((k) => k + '=' + st[k].toFixed(2));
  return '[' + parts.join(' ') + ' samples=' + st.samples + ']';
}

/** 是否有可用信号（给驱动层判断）。 */
export function hasSignal(text) {
  return Object.keys(extractSignals(text)).length > 0;
}

export default {
  DIMENSIONS, EMOTION_DIMENSIONS, EXPRESSION_DIMENSIONS, RELATION_DIMENSIONS,
  NEUTRAL, ALPHA, MIN_SAMPLES, REVERT_RATE, DEVIATION_THRESHOLD, TEXT_BUDGET,
  EMPTY_AXES, STATES,
  normalizeAxes, isFullV6,
  extractSignals, extractDialogueSignals, mergeSignals,
  drift, applyBaseline, applyTimeRevert, applyDailyRecover, applyRelation, refreshDerived,
  detectState, buildText, describeAxes, hasSignal,
  markBoundary, takeBoundary, BOUNDARY_HINT,
};
