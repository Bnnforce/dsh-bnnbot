/**
 * llm-memoir.test.mjs — 统一 LLM 层 + 回忆录生成
 *
 * 守住：思考块不进正文、超时不挂住、无服务给明确错误、路由回落配置、提示词含真实统计。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { collectText, collectTextWithTimeout, callText, routeFromConfig } from '../../lib/llm/index.js';
import { buildMemoir, cleanRow, computeStats, buildPrompt } from '../../lib/domain/memoir/index.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('llm-memoir');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** 假 llm 服务：可控 chunk 序列。 */
function fakeLlm(chunks, opts = {}) {
  return {
    async listProviders() {
      if (opts.throwProviders) throw new Error('远程查询失败');
      return [{ id: 'test-provider' }];
    },
    async listModels() { return [{ id: 'test-model' }]; },
    stream() {
      return (async function* gen() {
        for (const c of chunks) {
          if (opts.blockForever) await new Promise(() => {});
          yield c;
        }
      })();
    },
  };
}

function depsWith(ctxObj, extra = {}) {
  return { ...extra, ctx: { get: (name) => (name === 'llm' ? ctxObj : undefined) } };
}

function build() {
  const ws = makeTempDir('lm-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 2, configs: 0, states: 1, logs: 0, caches: 0 },
    kinds: {
      history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      people: { label: '小传', path: 'content/people', format: 'markdown-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'owner', legacy: null },
    },
    configs: {},
    states: {
      modelDefault: { label: '默认模型', path: 'state/model-default.json', writer: 'plugin', legacy: null },
    },
    logs: {}, caches: {},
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

await s.t('collectText：思考块与工具块不进正文', async () => {
  const text = await collectText((async function* gen() {
    yield { type: 'reasoning-delta', text: '我在想…' };
    yield { type: 'text-delta', text: '今天' };
    yield { type: 'tool-call', text: '{"a":1}' };
    yield { type: 'text-delta', text: '很好。' };
    yield '尾巴';
    yield { delta: { text: '！' } };
  })());
  s.eq(text, '今天很好。尾巴！', '只留正文');
});

await s.t('collectTextWithTimeout：超时返回 null，不挂住', async () => {
  const r = await collectTextWithTimeout((async function* gen() {
    await new Promise(() => {});
    yield 'never';
  })(), 30);
  s.eq(r, null, '超时 null');
});

await s.t('routeFromConfig：读 state/model-default.json', () => {
  const e = build();
  writeJsonAtomic(join(e.ud, 'state', 'model-default.json'), { enabled: true, provider: 'p1', model: 'm1' });
  s.eq(routeFromConfig(e.deps), { provider: 'p1', model: 'm1' }, '读到路由');
  writeJsonAtomic(join(e.ud, 'state', 'model-default.json'), { enabled: false, provider: 'p1', model: 'm1' });
  s.eq(routeFromConfig(e.deps), null, 'enabled=false 不用');
});

await s.t('callText：没注入 llm 给明确错误', async () => {
  const r = await callText({}, { prompt: 'x' });
  s.eq(r.ok, false, '不 ok');
  s.ok(String(r.error).includes('llm'), '说明没有服务');
});

await s.t('callText：正常返回正文（路由来自服务）', async () => {
  const r = await callText(depsWith(fakeLlm([{ type: 'reasoning-delta', text: '想' }, { type: 'text-delta', text: '结果' }])), { prompt: 'x' });
  s.eq(r.ok, true, 'ok');
  s.eq(r.text, '结果', '正文');
});

await s.t('callText：服务查询抛错时回落到配置文件', async () => {
  const e = build();
  writeJsonAtomic(join(e.ud, 'state', 'model-default.json'), { provider: 'cfg-p', model: 'cfg-m' });
  const deps = { ...e.deps, ctx: { get: () => fakeLlm([{ type: 'text-delta', text: 'A' }], { throwProviders: true }) } };
  const r = await callText(deps, { prompt: 'x' });
  s.eq(r.ok, true, 'ok');
  s.eq(r.text, 'A', '有正文');
});

await s.t('cleanRow：卡片/系统文本被过滤，长文截断', () => {
  s.eq(cleanRow({ text: '## 💰 我的积分 余额：**53**' }), '', '卡片');
  s.eq(cleanRow({ kind: 'self', text: '你好' }), '', '她自己');
  s.eq(cleanRow({ text: 'x'.repeat(200) }).length, 121, '截断到 120+省略号');
});

await s.t('computeStats / buildPrompt：统计与提示词', () => {
  const rows = [
    { userId: 'U1', name: '甲', text: 'a' },
    { userId: 'U1', name: '甲', text: 'b' },
    { userId: 'U2', name: '乙', text: 'c' },
  ];
  const stats = computeStats(['2026-12-09', '2026-12-10'], rows);
  s.eq(stats.messages, 3, '消息数');
  s.eq(stats.participants, 2, '人数');
  s.eq(stats.topSpeakers[0].name, '甲', '最多发言');
  const { system, prompt } = buildPrompt({ days: ['2026-12-09'], stats, samples: ['甲说的一句'] });
  s.ok(system.includes('回忆录'), 'system 有角色设定');
  s.ok(prompt.includes('甲说的一句'), 'prompt 含样例');
  s.ok(prompt.includes('2 个人说过话') || prompt.includes('2 个人'), 'prompt 含人数');
});

await s.t('buildMemoir：从存档生成，返回正文并带统计', async () => {
  const e = build();
  const hdir = join(e.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(hdir, { recursive: true });
  const now = Date.now();
  const day = dayKeyOf(now);
  const lines = [
    JSON.stringify({ s: 'U1', n: '甲', t: now, k: 'text', x: '今天打球赢了' }),
    JSON.stringify({ s: 'U2', n: '乙', t: now, k: 'text', x: '下周考试好慌' }),
    JSON.stringify({ s: 'U1', n: '甲', t: now, k: 'text', x: '## 系统卡片 余额：**1**' }),
  ].join('\n');
  writeFileSync(join(hdir, day + '.jsonl'), lines + '\n', 'utf8');
  const deps = { ...e.deps, ctx: { get: () => fakeLlm([{ type: 'text-delta', text: '这段时间大家在聊打球和考试。' }]) } };
  const r = await buildMemoir(deps, { groupId: GID, days: 7, now });
  s.eq(r.ok, true, 'ok');
  s.eq(r.text, '这段时间大家在聊打球和考试。', '正文');
  s.eq(r.stats.messages, 2, '只统计有效消息（卡片被滤）');
  s.eq(r.stats.participants, 2, '两人');
});

await s.t('buildMemoir：没有存档给明确错误', async () => {
  const e = build();
  const r = await buildMemoir({ ...e.deps, ctx: { get: () => fakeLlm([]) } }, { groupId: GID, days: 7 });
  s.eq(r.ok, false, '不 ok');
  s.ok(String(r.error).includes('没有存档'), '说明原因');
});

s.done();
