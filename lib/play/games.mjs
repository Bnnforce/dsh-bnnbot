/**
 * play/games.mjs — 玩法纯逻辑（猜拳 / 骰子 / 抽签 / 冷却）
 *
 * 从旧扩展包 `lib/pure/game-core.mjs` 搬来，**算法一行未改**，
 * 只删掉渲染相关（标题/按钮/卡片文案）—— 那是 QQ 侧的事。
 *
 * @module dsh-bnnbot/play/games
 */

export const DEFAULT_CONFIG = {
  /** 骰子：最多几个骰子（防 `/骰子 999d6` 刷屏）。 */
  maxDiceCount: 20,
  /** 骰子：最大面数（防 `1d99999` 超长输出）。 */
  maxDiceFaces: 1000,
  /** 骰子：修饰符绝对值上限。 */
  maxDiceModifier: 1000,
  /** 骰子：输出里最多列几个骰子明细（超过就只给总数）。 */
  maxDiceListed: 10,
  /** 冷却：同一人同一群两次命令的最小间隔（毫秒）。 */
  cooldownMs: 2000,
  /** 冷却状态最多记多少个 key（防内存无界增长）。 */
  cooldownMaxKeys: 5000,
};

/** 把外部配置收敛成合法值（越界夹住、类型不符回落默认，绝不抛）。 */

export function resolveConfig(raw) {
  const d = DEFAULT_CONFIG;
  const num = (v, fallback, min, max) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    maxDiceCount: num(src.maxDiceCount, d.maxDiceCount, 1, 100),
    maxDiceFaces: num(src.maxDiceFaces, d.maxDiceFaces, 2, 100000),
    maxDiceModifier: num(src.maxDiceModifier, d.maxDiceModifier, 0, 100000),
    maxDiceListed: num(src.maxDiceListed, d.maxDiceListed, 1, 50),
    cooldownMs: num(src.cooldownMs, d.cooldownMs, 0, 60000),
    cooldownMaxKeys: num(src.cooldownMaxKeys, d.cooldownMaxKeys, 100, 100000),
  };
}

// ══════════════════════════════ 猜拳 ══════════════════════════════

/** 三个手势（顺序无关，判定用 beats 表）。 */

export const RPS_HANDS = ['石头', '剪刀', '布'];

/** 每个手势赢哪个（石头赢剪刀、剪刀赢布、布赢石头）。 */
const RPS_BEATS = { 石头: '剪刀', 剪刀: '布', 布: '石头' };

/**
 * 把用户输入归一成手势。
 *
 * 为什么要这么宽容：群友不会严格按格式打 —— 会打「✊」、会打「rock」、
 * 会打「拳头」、会打「石頭」（繁体）。全都认，认不出才回引导。
 *
 * @returns 归一后的手势；无法识别 → 空串
 */

export function normalizeRps(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  const map = {
    石头: ['石头', '石頭', 'rock', 'r', '✊', '拳头', '拳', '锤子', '🔨'],
    剪刀: ['剪刀', 'scissors', 's', '✌️', '✌', '剪子', '剪刀手', '✂️', '✂'],
    布: ['布', 'paper', 'p', '🖐', '🖐️', '手掌', '五', '✋', '🤚'],
  };
  // ⚠️ 2026-11-09 修（测试抓到的真 bug）：
  //   初版写 `s.includes(a)` → "scissors" 里含 "s"（石头的别名）→ 被判成石头。
  //   改成两级：① 先做**全等**匹配（覆盖 r/s/p 这类缩写）；
  //             ② 再做**包含**匹配，但只允许长度 ≥2 的别名
  //                （单字符别名只参与全等，避免上面那种子串误命中）。
  for (const [hand, aliases] of Object.entries(map)) {
    if (aliases.some((a) => a === s)) return hand;
  }
  for (const [hand, aliases] of Object.entries(map)) {
    if (aliases.some((a) => a.length >= 2 && s.includes(a))) return hand;
  }
  return '';
}

/**
 * 判定胜负。
 * @returns `'win'`（她赢）/ `'lose'`（她输）/ `'tie'`
 */

export function judgeRps(mine, theirs) {
  if (mine === theirs) return 'tie';
  return RPS_BEATS[mine] === theirs ? 'win' : 'lose';
}

/**
 * 文案池 —— **这是"她有性格"的唯一来源**。
 *
 * 设计取向（对齐爱莉希雅人设：温柔俏皮、爱反问、会害羞但也会小得意）：
 *   · 赢：小得意但不刻薄，不用「菜」「弱」这类贬人词
 *   · 输：不服气但不撒泼，用「再来」而不是「你作弊」
 *   · 平：调侃式带过
 * 每档多条随机，避免连着玩看到同一句。
 */
const RPS_TEXTS = {
  win: [
    '嘿嘿，我赢啦～',
    '这回是我运气好～',
    '赢你了，开心一下。',
    '嗯哼，下次该你赢了吧？',
  ],
  lose: [
    '诶——输了，再来一次？',
    '这局算你的，别得意哦。',
    '唔，我记住了，下次不会让。',
    '差一点！再来再来。',
  ],
  tie: [
    '平了，心有灵犀？',
    '一样的，那我们再试一次？',
    '哈，想到一块去了。',
  ],
};

/**
 * 玩一局猜拳（**单轮直判，不走卡片**）。
 *
 * ⚠️ 2026-11-09 现状：`/猜拳` 已改为 botplay 卡片（盲出），**线上不再调用本函数**。
 *    保留它的理由：① 它是 `judgeRps` + 文案池的**参考实现**，单测靠它验证文案质量；
 *    ② 万一以后要做「纯文本降级路径」（卡片发不出去时），可以直接用。
 *
 * 🔴 但**不要**把它接到卡片流程里 —— 它会先说出自己出什么（`我出${mine}`），
 *    那正是本次要修的缺陷。卡片流程用 `rpsWaitingText` / `rpsRevealText`。
 *
 * @param raw  用户输入的手势（可能为空 = 随机）
 * @param rng  随机源（默认 Math.random；测试注入固定值）
 * @returns 回话文本
 */

export function playRps(raw, rng = Math.random) {
  const theirs = normalizeRps(raw);
  const mine = RPS_HANDS[Math.floor(rng() * RPS_HANDS.length)] ?? '石头';

  if (!theirs) {
    // 没给手势（或给了看不懂的）→ 先出一次，并引导下次怎么玩
    const tips = raw && String(raw).trim()
      ? `「${String(raw).trim().slice(0, 10)}」是啥手势呀？`
      : '';
    return `${tips}${tips ? '' : ''}我出${mine}。你出石头、剪刀还是布？`.trim();
  }

  const verdict = judgeRps(mine, theirs);
  const pool = RPS_TEXTS[verdict] ?? RPS_TEXTS.tie;
  const tail = pool[Math.floor(rng() * pool.length)] ?? '';

  if (verdict === 'tie') return `你也出${theirs}？${tail}`;
  const head = verdict === 'win'
    ? `你出${theirs}，我出${mine}。`
    : `你出${theirs}，我出${mine}。`;
  return `${head}${tail}`;
}

// ══════════════════ 猜拳 · 盲出（botplay 卡片版，2026-11-09 新增）══════════════════

/**
 * 盲出手势 —— 卡片发出时定一次，**卡片正文绝不显示**，只在点击结算时揭示。
 *
 * 为什么必须盲：初版 `/猜拳` 直接输出「我出石头。你出石头、剪刀还是布？」——
 * 对方照着克制出就必胜，游戏等于没有。这是设计缺陷，不是文案问题。
 */

export function pickBlindHand(rng = Math.random) {
  const i = Math.floor(rng() * RPS_HANDS.length);
  return RPS_HANDS[i] ?? '石头';
}

/** 卡片按钮 id → 手势（单点定义，避免命令/事件两处各写一份）。 */

export function parseDiceExpr(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) return null;
  // 严格全串匹配：可选个数(0-2位) + d/D + 面数(1-4位) + 可选修饰符
  const m = /^(\d{0,2})[dD](\d{1,4})([+-]\d{1,4})?$/.exec(s);
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  const faces = Number(m[2]);
  const modifier = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(count) || count < 1) return null;
  if (!Number.isFinite(faces) || faces < 1) return null;
  if (!Number.isFinite(modifier)) return null;
  return { count, faces, modifier };
}

/**
 * 掷骰子。
 *
 * @param raw 表达式字符串（空 = 默认 1d6）
 * @param cfg 已收敛的配置
 * @param rng 随机源
 * @returns 回话文本
 */

export function rollDice(raw, cfg = DEFAULT_CONFIG, rng = Math.random) {
  const c = cfg ?? DEFAULT_CONFIG;
  const expr = String(raw ?? '').trim();
  const parsed = expr ? parseDiceExpr(expr) : { count: 1, faces: 6, modifier: 0 };

  if (expr && !parsed) {
    return `「${expr.slice(0, 20)}」这个骰子表达式没看懂。可以这样写：/骰子 2d6 或 /骰子 d20`;
  }

  const count = Math.min(c.maxDiceCount, parsed.count);
  const faces = Math.min(c.maxDiceFaces, parsed.faces);
  const modifier = Math.max(-c.maxDiceModifier, Math.min(c.maxDiceModifier, parsed.modifier));

  const rolls = [];
  for (let i = 0; i < count; i += 1) {
    rolls.push(Math.floor(rng() * faces) + 1);
  }
  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + modifier;

  // 表达式标签：用户给了就回显（但用夹住后的值，避免回显一个没被执行的值）
  const label = `${count}d${faces}${modifier > 0 ? `+${modifier}` : modifier < 0 ? `${modifier}` : ''}`;

  // 明细：只列前 maxDiceListed 个，防超长刷屏
  const listed = rolls.slice(0, c.maxDiceListed);
  const detail = listed.join(' + ')
    + (modifier > 0 ? ` + ${modifier}` : modifier < 0 ? ` - ${Math.abs(modifier)}` : '')
    + (rolls.length > listed.length ? ` + …（还有 ${rolls.length - listed.length} 个）` : '');

  // 单骰的满值/最小提示（只在 1 个骰子时给，多了没意义）
  let flavor = '';
  if (count === 1) {
    if (rolls[0] === faces) flavor = ' 满值！';
    else if (rolls[0] === 1) flavor = ' …最小的。';
  }

  if (count === 1 && modifier === 0) {
    return `🎲 ${label} = ${total}${flavor}`;
  }
  return `🎲 ${label} = ${detail} = ${total}${flavor}`;
}

/**
 * 掷骰子（**结构化**版本，供 botplay 卡片用）。
 *
 * 与 `rollDice` 的区别：那个返回纯文本（给斜杠命令降级用），
 * 这个返回 `{ label, rolls, modifier, total, flavor, expr }`，由 `diceCardText` 拼卡片。
 *
 * @returns 结构体；表达式非法 → `{ invalid: true, expr }`
 */

export function rollDiceData(raw, cfg = DEFAULT_CONFIG, rng = Math.random) {
  const c = cfg ?? DEFAULT_CONFIG;
  const expr = String(raw ?? '').trim();
  const parsed = expr ? parseDiceExpr(expr) : { count: 1, faces: 6, modifier: 0 };
  if (expr && !parsed) return { invalid: true, expr };

  const count = Math.min(c.maxDiceCount, parsed.count);
  const faces = Math.min(c.maxDiceFaces, parsed.faces);
  const modifier = Math.max(-c.maxDiceModifier, Math.min(c.maxDiceModifier, parsed.modifier));

  const rolls = [];
  for (let i = 0; i < count; i += 1) rolls.push(Math.floor(rng() * faces) + 1);
  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + modifier;
  const label = `${count}d${faces}${modifier > 0 ? `+${modifier}` : modifier < 0 ? `${modifier}` : ''}`;

  let flavor = '';
  if (count === 1) {
    if (rolls[0] === faces) flavor = '满值！';
    else if (rolls[0] === 1) flavor = '最小的。';
  }
  return { label, rolls, modifier, total, flavor, expr: label, invalid: false };
}

/**
 * 拼骰子卡片正文（主人 2026-11-09 要求：显示「投到多少点」）。
 */
/** 骰面 emoji（1~6），超出范围用数字。 */
const DICE_FACE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function faceOf(n) {
  const v = Number(n) || 0;
  return v >= 1 && v <= 6 ? DICE_FACE[v - 1] : String(v);
}

export const FORTUNE_TIERS = [
  { key: 'great', label: '大吉', weight: 1, emoji: '🌟', min: 9, max: 10, tone: 'best' },
  { key: 'good', label: '中吉', weight: 3, emoji: '✨', min: 8, max: 8, tone: 'good' },
  { key: 'small', label: '小吉', weight: 5, emoji: '🍀', min: 7, max: 7, tone: 'good' },
  { key: 'last', label: '末吉', weight: 6, emoji: '🌱', min: 6, max: 6, tone: 'mild' },
  { key: 'plain', label: '平', weight: 5, emoji: '☁️', min: 5, max: 5, tone: 'mild' },
  { key: 'minor', label: '小凶', weight: 3, emoji: '🌧️', min: 3, max: 4, tone: 'low' },
  { key: 'bad', label: '凶', weight: 1, emoji: '⛈️', min: 1, max: 2, tone: 'low' },
];

/** 兼容：只要「吉」档的旧接口（外部若还按 key 取）。 */

export const FORTUNE_TIERS_LUCKY_ONLY = FORTUNE_TIERS.filter((t) => t.min >= 6);

/**
 * 签文来源：**外部金句库优先**（`人格/每日金句.txt`，300+ 条），读不到回退内置。
 *
 * 为什么用金句当签文（主人 2026-11-09 第三轮要求）：
 *   「金句库给抽签用」—— 原来的今日金句功能被移除，那批金句（都是积极、温和的）
 *   正好当签文：**不管抽到几分的签，配的话都是暖的**。
 *   这样即使抽到「凶」，读到的也是「慢一点也没关系」，不会真让人难受。
 */
const BUILTIN_LINES = [
  '慢一点也没关系，你又不赶着去成为别人。',
  '把今天过好，就已经赢过昨天的自己了。',
  '不必事事满分，及格也是一种活法。',
  '你不是懒，你只是电量需要充一会儿。',
  '能好好吃饭的人，运气一般不会太差。',
  '先照顾好自己的心情，再去照顾世界。',
  '有些事做不成，是老天在帮你省力气。',
  '别急，属于你的会在你准备好的时候来。',
  '允许自己普通，也允许自己闪闪发光。',
  '今天也要记得，你不是一个人在扛。',
  '休息不是偷懒，是为了走更远的路。',
  '你不需要向任何人证明你值得被喜欢。',
  '走慢一点，风景才看得清。',
  '遇到难过的事，先睡一觉，明天再想。',
  '好好吃饭、好好睡觉，是最低成本的转运。',
  '不是所有努力都要立刻有回声。',
  '世界很吵，记得听听自己的声音。',
  '别把别人的标准，当成自己的尺子。',
  '今天的你，已经比昨天更厉害一点了。',
  '遇到烂人烂事，绕开就是赢。',
  '想做的事现在就做，想见的人现在就见。',
  '生活不是考试，没有标准答案。',
];

/**
 * 加载签文库。
 *
 * @param deps.root  可选，数据根（`{root}/人格/每日金句.txt`）
 * @param deps.readFile  可选，读文件函数（测试注入，避免真读盘）
 * @returns 非空数组；任何失败都回退内置
 */

export function loadFortuneLines(deps) {
  try {
    const root = String(deps?.root ?? '').trim();
    if (!root) return BUILTIN_LINES.slice();
    const join = deps?.join;
    const readFile = deps?.readFile;
    if (typeof join !== 'function' || typeof readFile !== 'function') return BUILTIN_LINES.slice();
    const raw = readFile(join(root, '人格', '每日金句.txt'), 'utf8');
    const list = String(raw ?? '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter((x) => x && !x.startsWith('#') && !x.startsWith('//'));
    return list.length > 0 ? list : BUILTIN_LINES.slice();
  } catch {
    return BUILTIN_LINES.slice();
  }
}

/** 兼容旧接口：全部签文（内置那份，测试/诊断用）。 */

export const FORTUNE_LINES = BUILTIN_LINES.slice();

/**
 * 按权重抽一个签等（可注入 rng）。
 * @returns 签等对象（永远合法）
 */

export function pickFortuneTier(rng = Math.random) {
  const total = FORTUNE_TIERS.reduce((s, t) => s + t.weight, 0);
  let r = rng() * total;
  for (const t of FORTUNE_TIERS) {
    r -= t.weight;
    if (r < 0) return t;
  }
  return FORTUNE_TIERS[FORTUNE_TIERS.length - 1];
}

/** 在签等区间内取一个分数（1-10）。 */

export function pickFortuneScore(tier, rng = Math.random) {
  const t = tier && typeof tier === 'object' ? tier : FORTUNE_TIERS[4];
  const min = Math.max(1, Math.floor(Number(t.min) || 1));
  const max = Math.min(10, Math.floor(Number(t.max) || min));
  if (max <= min) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

/** 分数 → 星级（满分 5 星，按 10 分制换算）。 */

export function scoreStars(score) {
  const s = Math.max(0, Math.min(10, Math.floor(Number(score) || 0)));
  return Math.max(1, Math.round(s / 2));
}

/**
 * 抽一签（**每天固定一种** —— 2026-11-09 第四轮，主人要求）。
 *
 * 为什么改成按天固定：
 *   主人说「一天一种签，不用多种」。原来每次点都重抽，同一个人能反复抽到好签，
 *   签的意义就没了。现在**同一天同一个人永远是同一签**，第二天才换。
 *
 * 怎么做到「稳定」：
 *   · **不用 `Math.random`**（那每次都变）；用「日期 + 身份」做确定性散列当随机种子；
 *   · 种子输入：`日期键 | 用户身份 | 分组盐` —— 同一天同一人 → 同一种子 → 同一结果；
 *   · 跨天自动变（日期键变了）。
 *
 * 与旧行为的兼容：
 *   · 仍支持注入 `rng` 覆盖（测试/诊断用）；
 *   · 不传 `seed` 时退回旧行为（每次随机）—— 但**线上调用必须传 seed**。
 *
 * @param opts.seed   种子串（**线上必须给**：`YYYY-MM-DD|uid`）
 * @param opts.rng    可选，显式随机源（给了就忽略 seed，测试专用）
 * @param opts.lines  签文库
 * @returns `{ tier, score, line, seed, dateKey }`
 */

export function drawFortune(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const lines = Array.isArray(o.lines) && o.lines.length ? o.lines : BUILTIN_LINES;
  const seed = String(o.seed ?? '').trim();

  // 有显式 rng → 用它（测试）；否则用 seed 派生确定性随机源
  const rng = typeof o.rng === 'function'
    ? o.rng
    : (seed ? seededRng(seed) : Math.random);

  const tier = pickFortuneTier(rng);
  const score = pickFortuneScore(tier, rng);
  const i = Math.floor(rng() * lines.length);
  const line = lines[i] ?? lines[0];

  return { tier, score, line, seed, dateKey: seed ? seed.split('|')[0] : '' };
}

/**
 * 由种子串派生**确定性**随机源（同一 seed 永远产生同一序列）。
 *
 * 算法：FNV-1a 32 位散列 → mulberry32 伪随机。
 * 选它的理由：无依赖、分布够均匀、状态只有 32 位、可复现 —— 抽签不需要密码学强度。
 *
 * @returns `() => number`（每次调用返回 [0,1) 的下一个值）
 */

export function seededRng(seed) {
  const s = String(seed ?? '');
  // FNV-1a
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  // mulberry32
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 日期键（`YYYY-MM-DD`，按 +08:00 算 —— 不能用宿主时区，Android 可能是别的）。
 *
 * @param now 毫秒时间戳（默认 Date.now()）
 */

export function fortuneDateKey(now) {
  const ms = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const t = new Date(ms + 8 * 3600_000);
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 拼抽签卡片正文（**先吉凶+分数，再给签文**）。
 *
 * 格式：
 * ```
 * ## 🌟 今日签 · 大吉
 *
 * **运气 9/10**　★★★★★
 *
 * 慢一点也没关系，你又不赶着去成为别人。
 *
 * > 抽签图个乐，别当真。
 * ```
 */

export function createCooldown(cfg = DEFAULT_CONFIG) {
  const c = cfg ?? DEFAULT_CONFIG;
  const last = new Map();

  return {
    /**
     * 检查并占用一次。
     * @param key 通常是 `${gid}:${uid}`
     * @param now 当前时间（ms）
     * @returns `{ ok: true }` 放行；`{ ok: false, retryAfterMs }` 拒绝
     */
    check(key, now) {
      const k = String(key ?? '');
      const t = Number(now);
      const ms = Math.max(0, Number(c.cooldownMs) || 0);
      if (!k || !Number.isFinite(t)) return { ok: true };
      if (ms <= 0) return { ok: true };

      const prev = last.get(k);
      if (typeof prev === 'number' && t - prev < ms) {
        return { ok: false, retryAfterMs: ms - (t - prev) };
      }

      // 上限保护：超了清一半（Map 迭代序 = 插入序，够用）
      const cap = Math.max(1, Number(c.cooldownMaxKeys) || 5000);
      if (last.size >= cap && !last.has(k)) {
        let drop = Math.ceil(cap / 2);
        for (const kk of last.keys()) {
          if (drop-- <= 0) break;
          last.delete(kk);
        }
      }
      last.set(k, t);
      return { ok: true };
    },

    /** 清空（测试用 / 热重载时）。 */
    clear() { last.clear(); },

    /** 当前记录数（诊断用）。 */
    size() { return last.size; },
  };
}

/** 冷却拒绝时的统一回话（不报错、不禁言，只是提醒）。 */
