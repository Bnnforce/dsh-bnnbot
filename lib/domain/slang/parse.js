/**
 * domain/slang/parse — 黑话本解析与渲染（纯函数，零 IO）
 *
 * 格式（严格）：
 *   ## 词
 *   - 释义：xxx
 *   - 出处：xxx
 *   - 用法：xxx
 *
 * @module dsh-bnnbot/domain/slang/parse
 */

/** 单群最多保留多少条。 */
export const MAX_SLANG_PER_GROUP = 40;
/** 释义最长（防注入长文）。 */
export const MAX_DEFINITION_LEN = 60;
/** 常驻注入最多几条。 */
export const INLINE_TOP_N = 8;
/** 常驻注入最长多少字。 */
export const INLINE_MAX_CHARS = 60;

/**
 * 解析黑话 md。
 *
 * @param {string} md
 * @returns {Array<{word:string, definition:string, usage:string, source:string}>}
 */
export function parseSlang(md) {
  const out = [];
  let cur = null;
  for (const line of String(md || '').split('\n')) {
    const h = /^##\s+(.+)$/.exec(line.trim());
    if (h) {
      if (cur && cur.word) out.push(cur);
      cur = { word: h[1].trim(), definition: '', usage: '', source: '' };
      continue;
    }
    if (!cur) continue;
    const kv = /^-\s*(释义|用法|出处)[:：]\s*(.+)$/.exec(line.trim());
    if (!kv) continue;
    const [, k, v] = kv;
    if (k === '释义') cur.definition = v.trim().slice(0, MAX_DEFINITION_LEN);
    else if (k === '用法') cur.usage = v.trim();
    else cur.source = v.trim();
  }
  if (cur && cur.word) out.push(cur);
  return out;
}

/**
 * 渲染成 md（已确认态）。
 *
 * @param {Array<object>} list
 * @param {string} [groupLabel]
 * @returns {string}
 */
export function renderSlang(list, groupLabel = '') {
  const lines = ['# 群内黑话（' + groupLabel + '）', '', '> 已人工确认，会被注入到她的上下文。', ''];
  for (const s of list) {
    lines.push('## ' + s.word);
    if (s.definition) lines.push('- 释义：' + s.definition);
    if (s.source) lines.push('- 出处：' + s.source);
    if (s.usage) lines.push('- 用法：' + s.usage);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 渲染「单行常驻注入」文本（40-60 字以内）。
 *
 * @param {Array<{word:string, definition:string}>} list
 * @returns {string}
 */
export function renderInline(list) {
  const items = (Array.isArray(list) ? list : []).slice(0, INLINE_TOP_N)
    .map((s) => (s.definition ? s.word + '=' + s.definition : s.word))
    .filter(Boolean);
  if (!items.length) return '';
  let text = '本群黑话：' + items.join('；');
  if (text.length > INLINE_MAX_CHARS) text = text.slice(0, INLINE_MAX_CHARS - 1) + '…';
  return text;
}

export default { parseSlang, renderSlang, renderInline, MAX_SLANG_PER_GROUP };
