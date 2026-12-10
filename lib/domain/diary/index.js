/**
 * domain/diary — 日记（业务层）
 *
 * 每天给活跃群写一篇：读前一日的存档 → 统计 → LLM → 写 `content/diary/<角色>/<gid8>/<date>.md`
 *
 * 纪律：LLM 失败**不写占位**（旧实现写了「今天没能写成日记」也会被当成果）；
 * 这里失败就返回错误，等下一轮重试。
 *
 * @module dsh-bnnbot/domain/diary
 */

import { readHistoryRows } from '../../data/kinds/history.js';
import { writeDiary } from '../../data/kinds/diary.js';
import { callText } from '../../llm/index.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 一篇日记最多取多少条消息做素材。 */
export const MAX_SAMPLES = 80;

/**
 * 清洗一条消息（纯函数）。
 *
 * @param {{s?:string, x?:string, k?:string}} row
 * @returns {string}
 */
export function cleanRow(row) {
  if (!row || typeof row !== 'object') return '';
  if (row.k === 'self') return '';
  const t = String(row.x || '').trim();
  if (!t) return '';
  if (/^##\s/m.test(t) || /余额：\*\*/.test(t) || /^<@/.test(t)) return '';
  const x = t.replace(/<@!?[0-9A-Fa-f]+>/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (x.length < 2) return '';
  return x.length > 100 ? x.slice(0, 100) + '…' : x;
}

/**
 * 组提示词（纯函数）。
 *
 * @param {{date:string, samples:string[], people:number}} p
 * @returns {{system:string, prompt:string}}
 */
export function buildPrompt(p) {
  return {
    system: '你在写今天的日记。第一人称，写这一天群里发生的事和自己的感受，200-350 字；'
      + '只用素材里出现的内容，不编造事件与人名；不分点、不写标题，一段连续的文字。',
    prompt: '日期：' + p.date + '\n群里今天有 ' + p.people + ' 个人说话。\n一些原话：\n'
      + (p.samples || []).map((t) => '- ' + t).join('\n'),
  };
}

/**
 * 给一个群生成某天的日记。
 *
 * @param {{paths:object, registry:object, ctx?:object, config?:object}} deps
 * @param {{groupId:string, date?:string, now?:number}} input
 * @returns {Promise<{ok:boolean, date?:string, samples?:number, path?:string, error?:string}>}
 */
export async function generateDiary(deps, input) {
  const now = Number(input.now) || Date.now();
  const gid = String(input.groupId || '');
  if (!gid) return { ok: false, error: '缺少群号' };
  const date = String(input.date || dayKeyOf(now)).trim();

  let rows = [];
  try {
    rows = readHistoryRows(deps, gid, date).rows;
  } catch {
    return { ok: false, error: '日期格式不对' };
  }
  const samples = rows.map(cleanRow).filter(Boolean).slice(0, MAX_SAMPLES);
  if (samples.length < 3) return { ok: false, error: '这一天素材太少（少于 3 条）' };

  const people = new Set(rows.map((r) => String(r.s || '')).filter(Boolean)).size;
  const { system, prompt } = buildPrompt({ date, samples, people });
  const r = await callText(deps, { system, prompt, maxTokens: 600, timeoutMs: 30_000, tag: 'diary' });
  if (!r.ok) return { ok: false, error: r.error };

  const w = writeDiary(deps, gid, date, r.text);
  return w.ok ? { ok: true, date, samples: samples.length, path: w.path } : { ok: false, error: w.error };
}
