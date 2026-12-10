/**
 * misc.test.mjs — 去年今天 / 状态 / 自检
 *
 * 守住：只取跨年同月同日、状态计数、自检能发现未落盘项、自检仅主人。
 */

import { join } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { onThisDay, statusOf, selfCheck } from '../../lib/domain/misc/index.js';
import { makeDataSelfCheckTool } from '../../lib/tools/data-self-check.js';
import { makeReadStatusTool } from '../../lib/tools/read-status.js';

const s = createSuite('misc');
const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const OWNER = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';

function build(ownerIds = [OWNER]) {
  const ws = makeTempDir('mi-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 3, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      members: { label: '台账', path: 'content/members', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
      points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'global', writer: 'plugin', readable: true, writable: 'self', legacy: null },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  return {
    ws, ud,
    deps: {
      paths: { userData: ud, registry: join(ud, '_registry.json') },
      registry: JSON.parse(readFileSync(join(ud, '_registry.json'), 'utf8')),
      config: { readPrefer: 'new', ownerIds },
    },
  };
}

function history(env, date, rows) {
  const dir = join(env.ud, 'content', 'history', 'group_' + GID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, date + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}

await s.t('onThisDay：只取跨年同月同日', () => {
  const e = build();
  history(e, '2025-12-10', [{ s: 'U1', n: '甲', t: 1, k: 'text', x: '去年的话' }]);
  history(e, '2026-12-10', [{ s: 'U1', n: '甲', t: 2, k: 'text', x: '今年的话' }]);
  const now = new Date(2026, 11, 10, 12, 0, 0).getTime();
  const r = onThisDay(e.deps, { groupId: GID, now });
  s.eq(r.found, true, 'found');
  s.eq(r.dates, ['2025-12-10'], '只命中去年');
  s.eq(r.items[0].text, '去年的话', '内容');
});

await s.t('statusOf：计数与数据根', () => {
  const e = build();
  mkdirSync(join(e.ud, 'content', 'points'), { recursive: true });
  writeFileSync(join(e.ud, 'content', 'points', 'U1.json'), JSON.stringify({ balance: 5, stats: {} }), 'utf8');
  const st = statusOf(e.deps);
  s.eq(st.dataRoot, e.ud, 'root');
  s.ok(st.accounts >= 1, '账户数');
  s.eq(typeof st.groups, 'number', 'groups 是数字');
});

await s.t('selfCheck：登记了但没落盘 → ok:false 并列出', () => {
  const e = build();
  const r = selfCheck(e.deps);
  s.eq(r.ok, false, '不 ok');
  s.eq(r.entries, 3, '三条登记');
  s.ok(r.missing.some((x) => x.id === 'history'), '列出缺失项');
});

await s.t('read_status 工具能返回状态', async () => {
  const e = build();
  const t = makeReadStatusTool(e.deps);
  const r = await t.execute({}, {});
  s.eq(typeof r.groups, 'number', '有结果');
});

await s.t('read_self_check：非主人被拒', async () => {
  const e = build();
  const t = makeDataSelfCheckTool(e.deps);
  const bad = await t.execute({ requested_by: 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD' }, {});
  s.eq(bad.ok, false, '拒了');
  const ok = await t.execute({ requested_by: OWNER }, {});
  s.eq(typeof ok.entries, 'number', '主人能看');
});

s.done();
