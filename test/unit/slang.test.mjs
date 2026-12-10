/**
 * slang.test.mjs — 黑话本（解析 / 渲染 / 挖掘）
 *
 * 守住：md 格式契约、系统注入文本被过滤、只产候选不自动确认、候选文件落盘。
 */

import { join } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { parseSlang, renderInline, renderSlang } from '../../lib/domain/slang/parse.js';
import { cleanMessage, countCandidates } from '../../lib/domain/slang/extract.js';
import { readSlang, readCandidates, mineCandidates } from '../../lib/domain/slang/index.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('slang');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const KINDS = {
  slang: { label: '黑话本', path: 'content/slang', format: 'md-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
};

function build() {
  const ws = makeTempDir('sl-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 2, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: KINDS, configs: {}, states: {}, logs: {}, caches: {},
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new' },
    },
  };
}

await s.t('parseSlang：严格格式 + 释义截断', () => {
  const md = ['# x', '', '## 不要', '- 释义：不要逗我笑', '- 出处：群里', '- 用法：撒娇', '', '## 莫西莫西', '- 释义：' + 'a'.repeat(100)].join('\n');
  const list = parseSlang(md);
  s.eq(list.length, 2, '两条');
  s.eq(list[0].word, '不要', '词');
  s.eq(list[0].definition, '不要逗我笑', '释义');
  s.eq(list[0].usage, '撒娇', '用法');
  s.eq(list[0].source, '群里', '出处');
  s.eq(list[1].definition.length, 60, '释义截断到 60');
});

await s.t('renderInline：只取前 8 条且不超 60 字', () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ word: '词' + i, definition: '义' + i }));
  const text = renderInline(list);
  s.ok(text.length <= 60, '不超 60 字');
  s.ok(text.includes('词0'), '有内容');
});

await s.t('renderSlang：渲染后再解析回来一致', () => {
  const src = [{ word: '结缘', definition: '抽人', usage: '玩', source: '群' }];
  const again = parseSlang(renderSlang(src, '群名'));
  s.eq(again, src, '往返一致');
});

await s.t('cleanMessage：系统注入文本被过滤', () => {
  s.eq(cleanMessage({ s: 'self', x: '你好' }), '', '机器人自己');
  s.eq(cleanMessage({ x: '## 💰 我的积分 余额：**53**' }), '', '系统卡片');
  s.eq(cleanMessage({ x: '<@AAAA> 你是什么' }), '', '整条以 @ 开头就丢弃（原实现行为）');
  s.eq(cleanMessage({ x: '你是什么 <@AAAA>' }), '你是什么', '句中 @ 被剥掉');
  s.eq(cleanMessage({ x: 'https://x.com/a' }), '', '纯链接丢掉');
  s.eq(cleanMessage({ x: '莫西莫西' }), '莫西莫西', '正常保留');
});

await s.t('countCandidates：够次数才进候选', () => {
  const texts = ['莫西莫西', '莫西莫西', '莫西莫西', '只出现一次'];
  const list = countCandidates(texts, { minOccurrences: 3 });
  s.eq(list.map((x) => x.word).includes('莫西莫西'), true, '达到 3 次');
  s.eq(list.map((x) => x.word).includes('只出现一次'), false, '只出现 1 次');
});

await s.t('readSlang：真实目录结构读得到', () => {
  const e = build();
  const dir = join(e.ud, 'content', 'slang', GID.slice(0, 8));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '黑话.md'), renderSlang([{ word: '莫西莫西', definition: '在吗' }], '群'), 'utf8');
  const r = readSlang(e.deps, GID);
  s.eq(r.found, true, 'found');
  s.eq(r.words[0].word, '莫西莫西', '词');
  s.ok(r.inline.includes('莫西莫西'), 'inline 含词');
});

await s.t('mineCandidates：从存档挖出候选并写 候选.md（不碰 黑话.md）', () => {
  const e = build();
  const hdir = join(e.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(hdir, { recursive: true });
  const now = Date.now();
  const day = dayKeyOf(now);
  const lines = [];
  for (let i = 0; i < 5; i += 1) lines.push(JSON.stringify({ s: 'B1', n: '甲', t: now, k: 'text', x: '莫西莫西' }));
  lines.push(JSON.stringify({ s: 'B1', n: '甲', t: now, k: 'text', x: '## 系统卡片 余额：**1**' }));
  writeFileSync(join(hdir, day + '.jsonl'), lines.join('\n') + '\n', 'utf8');

  const r = mineCandidates(e.deps, GID, { lookbackDays: 14, minOccurrences: 3, now });
  s.eq(r.ok, true, 'ok');
  s.ok(r.words.some((w) => w.word === '莫西莫西'), '挖到词');
  s.ok(!r.words.some((w) => w.word === '余额'), '系统文本没进候选');
  const candFile = join(e.ud, 'content', 'slang', GID.slice(0, 8), '候选.md');
  s.ok(readFileSync(candFile, 'utf8').includes('莫西莫西'), '候选.md 已写');
  s.eq(readSlang(e.deps, GID).found, false, '确认态仍为空（不自动确认）');
});

s.done();
