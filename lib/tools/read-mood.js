/**
 * read-mood.js — 读情感（只读工具）
 *
 * @module dsh-bnnbot/tools/read-mood
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { readMoodAxes, readMoodDay } from '../data/kinds/mood.js';
import { refreshDerived, detectState, buildText, normalizeAxes } from '../persona/mood-state.mjs';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object}} deps
 */
export function makeReadMoodTool(deps) {
  return defineTool({
    name: 'read_mood',
    description: '读取她当前的情绪状态：六个情感轴、推断出的状态（如低落/累/紧绷）与提示语、最近一天的四维快照。只读。',
    parameters: {
      date: { type: 'string', description: '要哪天的快照（YYYY-MM-DD）；不填=最近一天。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          axes: {
            type: 'object',
            additionalProperties: false,
            description: '当前六轴（0-1）',
            properties: {
              valence: { type: 'number' },
              arousal: { type: 'number' },
              calm: { type: 'number' },
              expressiveness: { type: 'number' },
              playfulness: { type: 'number' },
              rapport: { type: 'number' },
            },
          },
          samples: { type: 'integer', description: '当前轴的样本数' },
          state: { type: 'string', description: '推断出的状态 id（可能为空）' },
          stateLabel: { type: 'string', description: '状态中文名' },
          hint: { type: 'string', description: '给模型的提示语（该用什么语气）' },
          text: { type: 'string', description: '可直接注入的底色文本（样本不足时为空）' },
          dayDate: { type: 'string', description: '快照日期' },
          dayDims: {
            type: 'object',
            additionalProperties: false,
            properties: {
              mood: { type: 'number' },
              energy: { type: 'number' },
              connection: { type: 'number' },
              composure: { type: 'number' },
              closeness: { type: 'number' },
              patience: { type: 'number' },
              confidence: { type: 'number' },
              focus: { type: 'number' },
            },
          },
          note: { type: 'string' },
        },
      },
      render: (_a, v) => {
        const ax = v.axes || {};
        const parts = Object.keys(ax).map((k) => k + ' ' + ax[k]);
        const day = v.dayDate ? '｜' + v.dayDate + ' ' + Object.keys(v.dayDims || {}).map((k) => k + ' ' + v.dayDims[k]).join(' ') : '';
        const st = v.stateLabel ? '｜状态：' + v.stateLabel : '';
        return [{ type: 'text', text: (parts.length ? '当前：' + parts.join(' ') : '没有情感轴') + st + day }];
      },
    },
    execute(args) {
      const cur = readMoodAxes(deps);
      const day = readMoodDay(deps, args.date);
      const pick = (src, keys) => {
        const out = {};
        for (const k of keys) if (typeof src[k] === 'number') out[k] = src[k];
        return out;
      };
      // 用算法层推断状态（样本不足时 hint/text 为空，这是设计：样本少不硬编）
      const baseAxes = normalizeAxes({ ...cur.axes, samples: cur.samples });
      const enriched = refreshDerived(baseAxes);
      const st = detectState(enriched, { rapport: Number(cur.axes.rapport) || 0.5 });
      const text = buildText(enriched, { rapport: Number(cur.axes.rapport) || 0.5 });

      return Promise.resolve({
        axes: pick(cur.axes, ['valence', 'arousal', 'calm', 'expressiveness', 'playfulness', 'rapport']),
        samples: cur.samples,
        state: st.state ? String(st.state.id) : '',
        stateLabel: st.state ? String(st.state.label) : '',
        hint: String(st.hint || ''),
        text,
        dayDate: day.date || '',
        dayDims: pick(day.dims, ['mood', 'energy', 'connection', 'composure', 'closeness', 'patience', 'confidence', 'focus']),
        ...(cur.found || day.found ? {} : { note: '还没有情感数据' }),
      });
    },
  });
}
