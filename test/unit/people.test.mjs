/**
 * people.test.mjs — 群友小传（读写 + 归纳 + 权限）
 *
 * 守住：旧日期条目兼容、追加去重与上限、只取该人发言、LLM 归纳门槛、只有主人能写。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { readPeople } from '../../lib/data/kinds/people.js';
import { stripDatedItems, appendProfile, recentMessagesOf, summarizeFromHistory } from '../../lib/domain/people/index.js';
import { makeWritePeopleMemoTool } from '../../lib/tools/write-people-memo.js';
import { dayKeyOf } from '../../lib/persona/time.mjs';

const s = createSuite('people');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UID = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const OWNER = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const STRANGER = 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';

function build(ownerIds = [OWNER]) {
  const ws = makeTempDir('pp-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 2, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      people: { label: '小传', path: 'content/people', format: 'markdown-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'owner', legacy: null },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new', ownerIds },
      ctx: { get: () => null },
    },
  };
}

await s.t('stripDatedItems：旧日期条目剥成纯文本', () => {
  s.eq(stripDatedItems('- 2026-12-01：爱问设定\n- 12-03：常用「收到」'), '爱问设定\n常用「收到」', '剥干净');
  s.eq(stripDatedItems('常发图片、语气调皮'), '常发图片、语气调皮', '无日期原样');
});

await s.t('appendProfile：新建 → 追加 → 去重', () => {
  const e = build();
  const r1 = appendProfile(e.deps, { userId: UID, text: '常发图片' });
  s.eq(r1.ok, true, '第一次 ok');
  s.eq(r1.changed, true, '写了');
  s.eq(readPeople(e.deps, UID).text.trim(), '常发图片', '内容');
  const r2 = appendProfile(e.deps, { userId: UID, text: '常发图片' });
  s.eq(r2.changed, false, '重复不写');
  const r3 = appendProfile(e.deps, { userId: UID, text: '语气调皮' });
  s.eq(r3.text.split('\n').length, 2, '两行');
});

await s.t('recentMessagesOf：只取该人、过滤卡片', () => {
  const e = build();
  const hdir = join(e.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(hdir, { recursive: true });
  const now = Date.now();
  const day = dayKeyOf(now);
  writeFileSync(join(hdir, day + '.jsonl'), [
    JSON.stringify({ s: UID, n: '甲', t: now, k: 'text', x: '我想抽卡' }),
    JSON.stringify({ s: STRANGER, n: '乙', t: now, k: 'text', x: '别人说的话' }),
    JSON.stringify({ s: UID, n: '甲', t: now, k: 'text', x: '## 系统卡片 余额：**5**' }),
  ].join('\n') + '\n', 'utf8');
  const msgs = recentMessagesOf(e.deps, GID, UID, 14, now);
  s.eq(msgs, ['我想抽卡'], '只留该人正常发言');
});

await s.t('summarizeFromHistory：发言太少不归纳', async () => {
  const e = build();
  const r = await summarizeFromHistory(e.deps, { userId: UID, groupId: GID, days: 14 });
  s.eq(r.ok, false, '不 ok');
  s.ok(String(r.error).includes('太少'), '说明原因');
});

await s.t('summarizeFromHistory：走 LLM 返回归纳', async () => {
  const e = build();
  const hdir = join(e.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(hdir, { recursive: true });
  const now = Date.now();
  const day = dayKeyOf(now);
  const lines = ['想抽卡', '这个角色我有了', '求配队'].map((x, i) => JSON.stringify({ s: UID, n: '甲', t: now + i, k: 'text', x }));
  writeFileSync(join(hdir, day + '.jsonl'), lines.join('\n') + '\n', 'utf8');
  const deps = {
    ...e.deps,
    ctx: { get: () => ({
      async listProviders() { return [{ id: 'p' }]; },
      async listModels() { return [{ id: 'm' }]; },
      stream() { return (async function* gen() { yield { type: 'reasoning-delta', text: '想' }; yield { type: 'text-delta', text: '常聊抽卡与配队。' }; })(); },
    }) },
  };
  const r = await summarizeFromHistory(deps, { userId: UID, groupId: GID, days: 14, now });
  s.eq(r.ok, true, 'ok');
  s.eq(r.text, '常聊抽卡与配队。', '归纳正文');
  s.eq(r.messages, 3, '用了 3 条');
});

await s.t('工具：主人 append / replace 能写，非主人被拒', async () => {
  const e = build();
  const tool = makeWritePeopleMemoTool(e.deps);
  const r1 = await tool.execute({ action: 'append', user_id: UID, requested_by: OWNER, text: '爱问设定' });
  s.eq(r1.ok, true, 'append ok');
  const r2 = await tool.execute({ action: 'replace', user_id: UID, requested_by: OWNER, text: '爱问设定，语气调皮' });
  s.eq(r2.ok, true, 'replace ok');
  s.eq(readPeople(e.deps, UID).text.trim(), '爱问设定，语气调皮', '替换生效');
  const r3 = await tool.execute({ action: 'append', user_id: UID, requested_by: STRANGER, text: '越权' });
  s.eq(r3.ok, false, '非主人被拒');
});

await s.t('工具：没有 ownerIds 时 fail-closed', async () => {
  const e = build([]);
  const tool = makeWritePeopleMemoTool(e.deps);
  const r = await tool.execute({ action: 'append', user_id: UID, requested_by: OWNER, text: 'x' });
  s.eq(r.ok, false, '拒了');
});

s.done();
