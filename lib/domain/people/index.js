/**
 * domain/people — 群友小传（业务层）
 *
 * 现状数据形状：`content/people/<uid>.md` 是一段人物素描（无 front-matter）。
 * 历史格式（`- 2026-12-01：…` 的带日期条目）已不再写入，但读的时候兼容：
 * 带日期的条目会被剥成纯文本，避免把日期当成特征。
 *
 * 能力：
 *   · appendProfile：追加一句观察（去重 + 长度上限）
 *   · summarizeFromHistory：从该人最近的发言用 LLM 归纳特征，合并进小传
 *
 * 权限：注册表 people 是 `writable: owner` —— 只有主人能写，工具层判定。
 *
 * @module dsh-bnnbot/domain/people
 */

import { readPeople, writePeople } from '../../data/kinds/people.js';
import { listHistoryDays, readHistoryRows } from '../../data/kinds/history.js';
import { callText } from '../../llm/index.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 小传最大长度（字符）。 */
export const MAX_PROFILE_CHARS = 1200;
/** 归纳时最多取多少条该人发言。 */
export const MAX_MESSAGES = 80;

/**
 * 把带日期的历史条目剥成纯文本（兼容旧格式）。
 *
 * @param {string} text
 * @returns {string}
 */
export function stripDatedItems(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^-\s*(?:20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}-\d{1,2})[:：]?\s*/, ''))
    .join('\n');
}

/**
 * 追加一句观察（去重；超长截断到上限）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {{userId:string, text:string}} input
 * @returns {{ok:boolean, changed?:boolean, text?:string, error?:string}}
 */
export function appendProfile(deps, input) {
  const uid = String(input.userId || '');
  const line = String(input.text || '').trim();
  if (!uid) return { ok: false, error: '缺少 user_id' };
  if (!line) return { ok: false, error: '内容为空' };

  const cur = readPeople(deps, uid);
  const base = stripDatedItems(cur.found ? cur.text : '');
  if (base.includes(line)) return { ok: true, changed: false, text: base };

  const joined = base ? base + '\n' + line : line;
  const out = joined.length > MAX_PROFILE_CHARS ? joined.slice(0, MAX_PROFILE_CHARS) : joined;
  const w = writePeople(deps, uid, out);
  return w.ok ? { ok: true, changed: true, text: out } : { ok: false, error: w.error };
}

/**
 * 取某人在最近 N 天的发言（清洗后）。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {string} groupId
 * @param {string} userId
 * @param {number} days
 * @param {number} now
 * @returns {string[]}
 */
export function recentMessagesOf(deps, groupId, userId, days, now) {
  const cutoff = dayKeyOf(now - days * 86_400_000);
  const out = [];
  for (const day of listHistoryDays(deps, groupId).filter((d) => d >= cutoff)) {
    const r = readHistoryRows(deps, groupId, day);
    for (const row of r.rows) {
      if (String(row.s || '') !== userId) continue;
      const t = String(row.x || '').trim();
      if (!t || t.length < 2 || t.length > 120) continue;
      if (/^##\s/m.test(t) || /余额：\*\*/.test(t) || /^<@/.test(t)) continue;
      out.push(t);
      if (out.length >= MAX_MESSAGES) return out;
    }
  }
  return out;
}

/**
 * 从最近发言归纳这个人（LLM），返回合并后的新小传（不改盘）。
 *
 * @param {{paths:object, registry:object, ctx?:object}} deps
 * @param {{userId:string, groupId:string, days?:number, now?:number}} input
 * @returns {Promise<{ok:boolean, text?:string, messages?:number, error?:string}>}
 */
export async function summarizeFromHistory(deps, input) {
  const days = Math.max(1, Math.min(30, Number(input.days) || 14));
  const now = Number(input.now) || Date.now();
  const msgs = recentMessagesOf(deps, input.groupId, input.userId, days, now);
  if (msgs.length < 3) return { ok: false, error: '最近发言太少（少于 3 条），不归纳' };

  const cur = readPeople(deps, input.userId);
  const old = stripDatedItems(cur.found ? cur.text : '').trim();

  const r = await callText(deps, {
    system: '你在写一个群友的人物素描。只写从发言里能看出来的特征（口头习惯、关注的东西、说话风格），'
      + '不编造现实身份、不评价人品、不写日期。一条连贯的短句或几句话，80-150 字。',
    prompt: (old ? '已有描述：' + old + '\n\n' : '') + '这个人最近说过的话：\n' + msgs.map((m) => '- ' + m).join('\n'),
    maxTokens: 300,
    timeoutMs: 30_000,
    tag: 'people',
  });
  if (!r.ok) return { ok: false, error: r.error, messages: msgs.length };
  return { ok: true, text: r.text.slice(0, MAX_PROFILE_CHARS), messages: msgs.length };
}
