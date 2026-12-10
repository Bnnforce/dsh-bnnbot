/**
 * domain/memoir — 回忆录（业务层）
 *
 * 用法：`/回忆录 [天数]` —— 让她讲这个群最近发生了什么。
 *
 * 分层：
 *   · 数据：data/kinds/history（我们自己的存档）+ readChronicle（群史作为背景）
 *   · 模型：lib/llm（统一调用层）
 *   · 本文件：清洗 → 统计 → 组提示 → 调模型 → 返回文本（不改盘）
 *
 * 纪律：**不编造**。提示里明确要求只写材料里出现的事；统计数字直接给它，避免它瞎猜。
 *
 * @module dsh-bnnbot/domain/memoir
 */

import { listHistoryDays, readHistory } from '../../data/kinds/history.js';
import { callText } from '../../llm/index.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 默认回看天数。 */
export const DEFAULT_DAYS = 7;
/** 单次最多取多少条消息进提示。 */
export const MAX_SAMPLES = 120;

/** 系统注入/卡片文本特征（清洗用）。 */
const NOISE = [/^##\s/m, /余额：\*\*/, /^<@/, /本群黑话/, /^(积分|签到|抽签|结缘)/];

/**
 * 清洗一条消息；返回 '' 表示丢弃。
 *
 * @param {{userId?:string, name?:string, text?:string, kind?:string}} row
 * @returns {string}
 */
export function cleanRow(row) {
  if (!row || typeof row !== 'object') return '';
  if (row.kind === 'self') return '';
  let x = String(row.text || '').trim();
  if (!x) return '';
  for (const re of NOISE) if (re.test(x)) return '';
  x = x.replace(/<@!?[0-9A-Fa-f]+>/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (x.length < 2) return '';
  if (x.length > 120) x = x.slice(0, 120) + '…';
  return x;
}

/**
 * 统计一批材料（纯函数）。
 *
 * @param {string[]} days
 * @param {Array<{userId:string, name:string, text:string}>} rows
 * @returns {{days:number, messages:number, participants:number, topSpeakers:Array<{name:string,count:number}>}}
 */
export function computeStats(days, rows) {
  const byUser = new Map();
  for (const r of rows) {
    const key = String(r.userId || r.name || '?');
    const cur = byUser.get(key) || { name: String(r.name || key), count: 0 };
    cur.count += 1;
    byUser.set(key, cur);
  }
  const topSpeakers = [...byUser.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  return { days: days.length, messages: rows.length, participants: byUser.size, topSpeakers };
}

/**
 * 组提示词（纯函数，便于单测）。
 *
 * @param {{days:string[], stats:object, samples:string[], groupLabel?:string}} p
 * @returns {{system:string, prompt:string}}
 */
export function buildPrompt(p) {
  const stats = p.stats || {};
  const lines = [
    '群里最近 ' + (stats.days || 0) + ' 天，共 ' + (stats.messages || 0) + ' 条消息，'
      + (stats.participants || 0) + ' 个人说过话。',
    stats.topSpeakers && stats.topSpeakers.length
      ? '说得最多的是：' + stats.topSpeakers.map((x) => x.name + '(' + x.count + ')').join('、') + '。'
      : '',
    '',
    '下面是这段时间里的一些原话（已清洗）：',
    ...(p.samples || []).map((t, i) => (i + 1) + '. ' + t),
  ].filter((x) => x !== '').join('\n');

  return {
    system: '你在写一段群聊回忆录。只写材料里真实出现的事与情绪，不要编造人名、事件或数字；'
      + '不用列表、不用小标题，一段连续的话，150-250 字，语气温柔克制。',
    prompt: lines,
  };
}

/**
 * 生成回忆录。
 *
 * @param {{paths:object, registry:object, ctx?:object}} deps
 * @param {{groupId:string, days?:number, now?:number}} input
 * @returns {Promise<{ok:boolean, text?:string, stats?:object, error?:string}>}
 */
export async function buildMemoir(deps, input) {
  const days = Math.max(1, Math.min(60, Number(input.days) || DEFAULT_DAYS));
  const now = Number(input.now) || Date.now();
  const gid = String(input.groupId || '');
  if (!gid) return { ok: false, error: '缺少群号' };

  const cutoff = dayKeyOf(now - days * 86_400_000);
  const available = listHistoryDays(deps, gid).filter((d) => d >= cutoff);
  if (!available.length) return { ok: false, error: '最近 ' + days + ' 天没有存档' };

  const rows = [];
  for (const day of available) {
    const r = readHistory(deps, gid, day, { limit: 300 });
    for (const item of r.items || []) {
      const text = cleanRow({ userId: item.userId, name: item.name, text: item.text, kind: item.kind });
      if (text) rows.push({ userId: String(item.userId || ''), name: String(item.name || ''), text });
    }
  }
  if (!rows.length) return { ok: false, error: '存档里没有可用内容' };

  const stats = computeStats(available, rows);
  const samples = rows.slice(0, MAX_SAMPLES).map((r) => r.text);
  const { system, prompt } = buildPrompt({ days: available, stats, samples });

  const r = await callText(deps, { system, prompt, maxTokens: 500, timeoutMs: 30_000, tag: 'memoir' });
  if (!r.ok) return { ok: false, error: r.error, stats };
  return { ok: true, text: r.text, stats };
}
