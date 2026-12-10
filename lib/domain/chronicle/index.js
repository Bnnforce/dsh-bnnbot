/**
 * domain/chronicle — 群史（业务层）
 *
 * 数据：content/chronicle/group_<gid>/{events.jsonl, chronicle.md}
 * 算法：把一天的存档按「间隔 >30 分钟」切成场次 → 事件账本 → LLM 写叙述
 *
 * 纪律：
 *   · **LLM 失败绝不覆盖旧叙述**（旧实现踩过：返回 null 时写了空串，整段历史被清空）
 *   · 事件按 id 去重追加，重复跑任务不会重复记账
 *
 * @module dsh-bnnbot/domain/chronicle
 */

import { readEvents, appendEvents, writeChronicle, readChronicle } from '../../data/kinds/chronicle.js';
import { readHistoryRows } from '../../data/kinds/history.js';
import { callText } from '../../llm/index.js';
import { dayKeyOf } from '../../persona/time.mjs';

/** 场次间隔（毫秒）：超过这个空档算两场。 */
export const SESSION_GAP_MS = 30 * 60 * 1000;
/** 一场至少几条才算「有内容」。 */
export const MIN_SESSION_MSGS = 3;

/**
 * 把一段时间的消息切成场次（纯函数）。
 *
 * @param {Array<{s:string,n?:string,t:number,x?:string,k?:string}>} rows 需按 t 升序
 * @param {{gapMs?:number, minMsgs?:number}} [opts]
 * @returns {Array<object>} 事件
 */
export function buildSessions(rows, opts = {}) {
  const gap = Number(opts.gapMs) > 0 ? Number(opts.gapMs) : SESSION_GAP_MS;
  const minMsgs = Number(opts.minMsgs) > 0 ? Number(opts.minMsgs) : MIN_SESSION_MSGS;
  const list = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && Number.isFinite(Number(r.t)))
    .sort((a, b) => Number(a.t) - Number(b.t));

  const sessions = [];
  let cur = null;
  for (const r of list) {
    const at = Number(r.t);
    if (!cur || at - cur.endAt > gap) {
      if (cur) sessions.push(cur);
      cur = { startAt: at, endAt: at, users: new Set(), msgCount: 0, day: dayKeyOf(at) };
    }
    cur.endAt = at;
    cur.msgCount += 1;
    if (r.s) cur.users.add(String(r.s));
  }
  if (cur) sessions.push(cur);

  return sessions
    .filter((x) => x.msgCount >= minMsgs)
    .map((x, i) => {
      const participants = [...x.users].sort();
      // 分数：条数 + 人数权重（简单可解释，旧实现也是启发式）
      const score = Math.min(100, Math.round(x.msgCount * 0.6 + participants.length * 8));
      return {
        id: 'evt-' + x.day.replace(/-/g, '') + '-' + (i + 1),
        date: x.day,
        startAt: x.startAt,
        endAt: x.endAt,
        participants,
        msgCount: x.msgCount,
        emotionPeak: 0,
        score,
        qualified: x.msgCount >= 8 || participants.length >= 3,
      };
    });
}

/**
 * 组叙述提示词（纯函数）。
 *
 * @param {Array<object>} events
 * @returns {{system:string, prompt:string}}
 */
export function buildNarrativePrompt(events) {
  const list = (Array.isArray(events) ? events : []).slice(-40);
  const lines = list.map((e) => {
    const mins = Math.max(1, Math.round((Number(e.endAt) - Number(e.startAt)) / 60000));
    return '- ' + e.date + '：' + (e.participants ? e.participants.length : 0) + ' 人，'
      + e.msgCount + ' 条，聊了约 ' + mins + ' 分钟，热度 ' + e.score;
  });
  return {
    system: '你在写一个群的编年史。把下面这些场次写成一段连贯的中文叙述，150-250 字；'
      + '只写这些数字能支持的事，不编造人名、具体对话或数字；不分点、不写标题，语气克制。',
    prompt: lines.join('\n'),
  };
}

/**
 * 刷新一个群的群史：补事件 + （有新事件时）重写叙述。
 *
 * @param {{paths:object, registry:object, ctx?:object}} deps
 * @param {{groupId:string, dates?:string[], now?:number}} input
 * @returns {Promise<{ok:boolean, added:number, total:number, narrative?:boolean, error?:string}>}
 */
export async function refreshGroup(deps, input) {
  const now = Number(input.now) || Date.now();
  const gid = String(input.groupId || '');
  if (!gid) return { ok: false, added: 0, total: 0, error: '缺少群号' };

  const existing = readEvents(deps, gid);
  const known = new Set(existing.map((e) => String(e.id || '')));
  const dates = Array.isArray(input.dates) && input.dates.length
    ? input.dates
    : [dayKeyOf(now - 86_400_000), dayKeyOf(now)];

  const fresh = [];
  for (const date of dates) {
    let rows = [];
    try {
      rows = readHistoryRows(deps, gid, date).rows;
    } catch { rows = []; }
    for (const evt of buildSessions(rows)) {
      if (known.has(evt.id)) continue;
      known.add(evt.id);
      fresh.push(evt);
    }
  }

  if (fresh.length) {
    const w = appendEvents(deps, gid, fresh);
    if (!w.ok) return { ok: false, added: 0, total: existing.length, error: w.error };
  }

  const total = existing.length + fresh.length;
  if (!fresh.length) return { ok: true, added: 0, total, narrative: false };

  const events = readEvents(deps, gid);
  const { system, prompt } = buildNarrativePrompt(events);
  const r = await callText(deps, { system, prompt, maxTokens: 500, timeoutMs: 30_000, tag: 'chronicle' });
  if (!r.ok) {
    // ★ 失败不覆盖旧叙述
    return { ok: true, added: fresh.length, total, narrative: false, error: r.error };
  }
  const w = writeChronicle(deps, gid, r.text);
  const cur = readChronicle(deps, gid, 1);
  return { ok: true, added: fresh.length, total: cur.eventCount, narrative: w.ok };
}
