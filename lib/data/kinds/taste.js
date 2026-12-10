/**
 * kinds/taste.js — 人生清单（她喜欢什么/讨厌什么）
 *
 * 形状：content/taste/<角色>.md，分类用 `## `，条目用 `### ` 或 `- `。
 * 多个角色时按 `preferPersona` 或第一个文件取。
 *
 * @module dsh-bnnbot/data/kinds/taste
 */

import { join } from 'node:path';
import { readText, listFiles } from '../io/read.js';
import { readDir } from '../registry.js';

const MAX_CHARS = 6000;

/**
 * 解析人生清单 md。
 *
 * @param {string} md
 * @returns {{sections:Array<{title:string, items:string[]}>, text:string}}
 */
export function parseTaste(md) {
  const text = String(md || '');
  const sections = [];
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      if (cur) sections.push(cur);
      cur = { title: h2[1].trim(), items: [] };
      continue;
    }
    if (!cur) continue;
    const h3 = /^###\s+(.+)$/.exec(line);
    if (h3) { cur.items.push(h3[1].trim()); continue; }
    const li = /^-\s+(.+)$/.exec(line);
    if (li) cur.items.push(li[1].trim());
  }
  if (cur) sections.push(cur);
  return { sections, text };
}

/**
 * 读人生清单。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 * @param {{persona?:string}} [opts]
 * @returns {{found:boolean, persona:string, sections:Array<object>, text:string, truncated:boolean, note?:string}}
 */
export function readTaste(deps, opts = {}) {
  const dir = readDir(deps, 'taste');
  const files = listFiles(dir).filter((f) => f.endsWith('.md'));
  if (!files.length) return { found: false, persona: '', sections: [], text: '', truncated: false, note: '还没有人生清单' };
  const asked = String(opts.persona || '').trim();
  const pick = (asked && files.includes(asked + '.md'))
    ? asked + '.md'
    : ((deps.config && deps.config.personaName && files.includes(deps.config.personaName + '.md')) ? deps.config.personaName + '.md' : files[0]);
  const raw = readText(join(dir, pick), '');
  const truncated = raw.length > MAX_CHARS;
  const parsed = parseTaste(truncated ? raw.slice(0, MAX_CHARS) : raw);
  return {
    found: true,
    persona: pick.replace(/\.md$/, ''),
    sections: parsed.sections,
    text: truncated ? raw.slice(0, MAX_CHARS) : raw,
    truncated,
  };
}
