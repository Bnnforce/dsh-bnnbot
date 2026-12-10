/**
 * domain/slang — 黑话本（业务层，唯一实现）
 *
 * 读：data/kinds/slang（md 文件） + domain/slang/parse（纯函数）
 * 挖：data/kinds/history（我们的存档） + domain/slang/extract（纯函数）
 *
 * 纪律：**只挖候选，不自动确认**。确认是人的动作。
 *
 * @module dsh-bnnbot/domain/slang
 */

import { readConfirmedText, readCandidatesText, writeCandidatesText } from '../../data/kinds/slang.js';
import { readHistory, listHistoryDays } from '../../data/kinds/history.js';
import { parseSlang, renderInline, MAX_SLANG_PER_GROUP } from './parse.js';
import { cleanMessage, countCandidates, LOOKBACK_DAYS } from './extract.js';
import { dayKeyOf } from '../../persona/time.mjs';

/**
 * 读某群已确认黑话。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {{found:boolean, words:Array<object>, inline:string, note?:string}}
 */
export function readSlang(deps, groupId) {
  const md = readConfirmedText(deps, groupId);
  const words = parseSlang(md).slice(0, MAX_SLANG_PER_GROUP);
  if (!words.length) {
    return { found: false, words: [], inline: '', note: '这个群还没有确认过的黑话' };
  }
  return { found: true, words, inline: renderInline(words) };
}

/**
 * 读候选（已挖出来但没确认的）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @returns {{count:number, text:string}}
 */
export function readCandidates(deps, groupId) {
  const text = readCandidatesText(deps, groupId);
  const count = text ? (text.match(/^\|\s*[^|]+\s*\|/gm) || []).length - 2 : 0;
  return { count: Math.max(0, count), text };
}

/**
 * 挖候选：扫最近 N 天存档 → 过滤 → 计数 → 写 候选.md。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {{lookbackDays?:number, minOccurrences?:number, now?:number}} [opts]
 * @returns {{ok:boolean, scanned:number, words:Array<object>, path?:string, error?:string}}
 */
export function mineCandidates(deps, groupId, opts = {}) {
  const lookback = Number(opts.lookbackDays) > 0 ? Number(opts.lookbackDays) : LOOKBACK_DAYS;
  const now = Number(opts.now) || Date.now();
  const days = listHistoryDays(deps, groupId).filter((d) => d >= dayKeyOf(now - lookback * 86_400_000));
  if (!days.length) return { ok: false, scanned: 0, words: [], error: '最近 ' + lookback + ' 天没有存档' };

  const texts = [];
  let scanned = 0;
  for (const day of days) {
    const r = readHistory(deps, groupId, day, { limit: 400 });
    for (const item of r.items || []) {
      scanned += 1;
      const t = cleanMessage({ s: item.kind === 'self' ? 'self' : item.userId, n: item.name, x: item.text });
      if (t) texts.push(t);
    }
  }

  const words = countCandidates(texts, { minOccurrences: opts.minOccurrences });
  const lines = [
    '# 候选黑话（待人工确认）',
    '',
    '> 生成：' + new Date(now).toISOString().slice(0, 16).replace('T', ' '),
    '> 扫描消息：' + scanned + ' 条 ｜ 回看：' + lookback + ' 天',
    '',
    '**这些是自动挖出来的，未经验证。确认后手动复制到 `黑话.md`。**',
    '',
    '| 词 | 次数 | 样例 | 建议 |',
    '|---|---|---|---|',
  ];
  for (const w of words) {
    let hint = '待判断';
    if (/^(你好|谢谢|晚安|早安|生日快乐|干嘛)/.test(w.word)) hint = '日常用语，不建议';
    else if (/表情|图片|链接/.test(w.word)) hint = '媒体残渣，忽略';
    lines.push('| ' + w.word + ' | ' + w.count + ' | ' + String(w.samples || '').replace(/\|/g, '/') + ' | ' + hint + ' |');
  }
  const w = writeCandidatesText(deps, groupId, lines.join('\n') + '\n');
  return w.ok
    ? { ok: true, scanned, words, path: w.path }
    : { ok: false, scanned, words, error: w.error };
}
