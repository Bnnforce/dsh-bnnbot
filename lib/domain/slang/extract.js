/**
 * domain/slang/extract — 从群聊记录里挖候选黑话（纯函数 + history 读取）
 *
 * 为什么只产出候选：实测 879 条真实消息，不过滤时前 6 名有 5 个是系统注入文本。
 * 所以流程是「自动候选 → 人工确认 → 才进上下文」。
 *
 * 三道过滤：
 *   ① 发送者：排除机器人自己
 * ② 系统文本：排除我们注入的提示
 *   ③ 格式：剥 @ / 链接 / 媒体标记，太短太长丢弃
 *
 * @module dsh-bnnbot/domain/slang/extract
 */

/** 最少出现次数。 */
export const MIN_OCCURRENCES = 3;
/** 回看天数。 */
export const LOOKBACK_DAYS = 14;

/** 系统注入文本特征（命中即丢弃）。 */
export const SYSTEM_TEXT_PATTERNS = [
  /^##\s/m,
  /余额：\*\*/,
  /积分|签到|抽签|结缘|排行榜/,
  /^<@/,
  /本群黑话/,
];

/** 日常词（不算黑话）。 */
export const COMMON_WORDS = new Set([
  '你好', '谢谢', '晚安', '早安', '生日快乐', '哈哈', '好的', '收到', '在吗', '没有', '可以',
]);

/**
 * 清理一条存档消息；返回 '' 表示丢弃。
 *
 * @param {{s?:string, n?:string, x?:string}} raw
 * @returns {string}
 */
export function cleanMessage(raw) {
  if (!raw || typeof raw !== 'object') return '';
  if (raw.s === 'self') return '';
  if (String(raw.n || '') === '机器人') return '';
  let x = String(raw.x || '');
  if (!x) return '';
  for (const re of SYSTEM_TEXT_PATTERNS) if (re.test(x)) return '';
  x = x.replace(/<@!?[0-9A-Fa-f]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[[^\]]{1,12}\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (x.length < 2 || x.length > 40) return '';
  for (const re of SYSTEM_TEXT_PATTERNS) if (re.test(x)) return '';
  return x;
}

/**
 * 从文本抽 2-4 字中文片段。
 *
 * @param {string} text
 * @returns {string[]}
 */
export function extractWords(text) {
  const out = [];
  for (const m of String(text).matchAll(/[\u4e00-\u9fa5]{2,4}/g)) out.push(m[0]);
  return out;
}

/**
 * 从一批已清理的文本里统计候选词。
 *
 * @param {string[]} texts
 * @param {{minOccurrences?:number}} [opts]
 * @returns {Array<{word:string, count:number, samples:string}>}
 */
export function countCandidates(texts, opts = {}) {
  const min = Number(opts.minOccurrences) > 0 ? Number(opts.minOccurrences) : MIN_OCCURRENCES;
  const stat = new Map();
  for (const t of texts) {
    const seen = new Set();
    for (const w of extractWords(t)) {
      if (COMMON_WORDS.has(w)) continue;
      if (seen.has(w)) continue;
      seen.add(w);
      const cur = stat.get(w) || { word: w, count: 0, samples: '' };
      cur.count += 1;
      if (!cur.samples) cur.samples = t.slice(0, 30);
      stat.set(w, cur);
    }
  }
  return [...stat.values()].filter((x) => x.count >= min).sort((a, b) => b.count - a.count).slice(0, 40);
}

export default { cleanMessage, extractWords, countCandidates };
